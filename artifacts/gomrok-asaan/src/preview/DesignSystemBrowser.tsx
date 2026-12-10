import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Sun, Moon, Search, ArrowUpLeft, Layers2, Menu, X } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/field";
import { ALL_ENTRIES, DESIGN_SYSTEM, NAV_GROUPS, OVERVIEW_ENTRY } from "./registry";
import "./browser.css";

function hashId() {
  const candidate = new URLSearchParams(window.location.hash.slice(1)).get("page");
  return ALL_ENTRIES.some(e => e.id === candidate) ? candidate! : OVERVIEW_ENTRY.id;
}
function initialTheme() {
  const requested = new URLSearchParams(window.location.search).get("theme");
  return requested === "dark" ? "dark" : "light";
}
export function DesignSystemBrowser() {
  const [selected, setSelected] = useState(hashId);
  const [theme, setTheme] = useState(initialTheme);
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const changed = () => {setSelected(hashId());setMenuOpen(false);window.scrollTo({top:0});};
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  }, [theme]);
  useEffect(() => {
    function escape(event:KeyboardEvent) {
      if (event.key === "Escape" && menuOpen) {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }
    window.addEventListener("keydown",escape);
    return () => window.removeEventListener("keydown",escape);
  },[menuOpen]);
  const groups = useMemo(() => NAV_GROUPS.map(group => ({...group,entries:group.entries.filter(e => e.label.includes(search.trim()))})).filter(group => group.entries.length), [search]);
  const current = ALL_ENTRIES.find(entry => entry.id === selected) ?? OVERVIEW_ENTRY;
  const Page = current.component;
  const link = (entry: typeof OVERVIEW_ENTRY) => <a key={entry.id} href={`#page=${entry.id}`} className={selected === entry.id ? "active" : ""} aria-current={selected === entry.id ? "page" : undefined}>{entry.label}<span aria-hidden="true">←</span></a>;
  return <div className="ds-browser">
    <a className="skip-link" href="#preview-content" onClick={event => {event.preventDefault();document.getElementById("preview-content")?.focus();}}>رفتن به محتوای صفحه</a>
    {menuOpen && <button className="nav-scrim" aria-label="بستن فهرست اجزا" onClick={() => setMenuOpen(false)}/>}
    <aside id="component-navigation" className={`browser-sidebar ${menuOpen ? "is-open" : ""}`} aria-label="فهرست سیستم طراحی">
      <a className="browser-brand" href="#page=overview">
        <img src={`${import.meta.env.BASE_URL}brand-mark.svg`} alt="" width="42" height="42"/>
        <span><strong>{DESIGN_SYSTEM.title}</strong><small>GOMROK ASAAN</small></span>
      </a>
      <div className="sidebar-intro"><span>سیستم طراحی</span><span className="small-version">نسخهٔ اولیه</span></div>
      <div className="nav-search"><Search size={16} aria-hidden="true"/><Input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجوی اجزا…" aria-label="جستجوی اجزای سیستم طراحی"/></div>
      <nav><div className="nav-overview">{link(OVERVIEW_ENTRY)}</div>
        {groups.map(group => <div className="nav-group" key={group.label}><h2>{group.label}</h2>{group.entries.map(link)}</div>)}
        {groups.length === 0 && <p className="ga-hint nav-empty">جزئی با این نام پیدا نشد.</p>}
      </nav>
      <div className="sidebar-note"><Layers2 size={19} aria-hidden="true"/><p>ظاهر جدید، رفتار آشنا<br/><strong>بدون تغییر حساب‌ها</strong></p></div>
    </aside>
    <div className="browser-main">
      <header className="browser-topbar">
        <div className="breadcrumb"><span>سیستم طراحی</span><span>/</span><strong>{current.label}</strong></div>
        <a className="mobile-brand" href="#page=overview"><img src={`${import.meta.env.BASE_URL}brand-mark.svg`} alt="" width="32" height="32"/><strong>گمرک آسان</strong></a>
        <Button ref={menuButton} className="mobile-menu-toggle" size="icon" variant="secondary" aria-label={menuOpen ? "بستن فهرست" : "فهرست اجزا"} aria-expanded={menuOpen} aria-controls="component-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={22} aria-hidden="true"/> : <Menu size={22} aria-hidden="true"/>}</Button>
        <div className="theme-switch" role="group" aria-label="حالت رنگ">
          <button type="button" aria-label="حالت روشن" aria-pressed={theme === "light"} onClick={() => setTheme("light")}><Sun size={16} aria-hidden="true"/><span>روشن</span></button>
          <button type="button" aria-label="حالت تیره" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}><Moon size={16} aria-hidden="true"/><span>تیره</span></button>
        </div>
        <a className="topbar-link" href="#page=brand-logo">هویت برنامه <ArrowUpLeft size={15} aria-hidden="true"/></a>
      </header>
      <main className="browser-content" id="preview-content" tabIndex={-1}>
        <Suspense fallback={<p role="status">در حال نمایش جزء…</p>}><Page/></Suspense>
      </main>
    </div>
  </div>;
}
