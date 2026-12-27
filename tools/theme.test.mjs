import {readFileSync, readdirSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

const root = new URL("../public/", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");

test("На каждой странице выбор темы загружается до стилей", () => {
  for (const file of readdirSync(root).filter(name => name.endsWith(".html"))) {
    const html = read(file);
    const theme = html.indexOf('<script src="theme.js');
    assert(theme >= 0 && theme < html.indexOf('<link rel="stylesheet"'), file);
    assert(html.includes('<script src="shell.js'), file);
  }
});

function openPage(localStorage) {
  const root = {dataset:{}}, meta = {}, events = {};
  const button = {
    hidden:true,
    setAttribute(name,value) { this[name]=value; },
    addEventListener(name,fn) { this[name]=fn; }
  };
  const context = {
    localStorage,
    window:{addEventListener(name,fn) { events[name]=fn; }},
    document:{documentElement:root, querySelector:()=>meta}
  };
  const bind = runInNewContext(read("theme.js") + "\nbindThemeToggle", context);
  const initial = root.dataset.theme;
  bind(button);
  return {button, initial, events, root, meta};
}

test("Выбор переживает переход на другую страницу и синхронизируется во вкладках", () => {
  const data = new Map();
  const storage = {getItem:key=>data.get(key), setItem:(key,val)=>data.set(key,val)};
  const first = openPage(storage);
  assert.equal(first.initial,"light");
  assert(!first.button.hidden);
  first.button.click();
  assert.equal(first.button["aria-pressed"],"true");
  assert.equal(first.meta.content,"#191c1b");
  const second = openPage(storage);
  assert.equal(second.initial,"dark");
  second.button.click();
  first.events.storage({key:"skinradar-site.theme"});
  assert.equal(first.root.dataset.theme,"light");
  assert.equal(first.button["aria-pressed"],"false");
});

test("Запрет хранилища не мешает сменить тему на открытой странице", () => {
  const deny = () => { throw new Error("Storage unavailable"); };
  const page = openPage({getItem:deny,setItem:deny});
  page.button.click();
  assert.equal(page.root.dataset.theme,"dark");
  page.button.click();
  assert.equal(page.root.dataset.theme,"light");
});
