import { lazy, type ComponentType } from "react";
import { Overview, Brand, Colors, Fonts, Layout } from "./foundations";

export type Entry = {id:string; label:string; component:ComponentType};
export type NavGroup = {label:string; entries:Entry[]};
export const DESIGN_SYSTEM = {title:"گمرک آسان",description:"سیستم طراحی میز کمیسیون گمرک"};
export const OVERVIEW_ENTRY:Entry = {id:"overview",label:"نمای کلی",component:Overview};
export const NAV_GROUPS:NavGroup[] = [
  {label:"هویت و پایه‌ها",entries:[
    {id:"brand-logo",label:"نشان برنامه",component:Brand},
    {id:"brand-colors",label:"رنگ‌ها",component:Colors},
    {id:"font-families",label:"خط و عددها",component:Fonts},
    {id:"layout-spacing",label:"فاصله و چیدمان",component:Layout},
  ]},
  {label:"اجزای اصلی",entries:[
    {id:"buttons",label:"دکمه‌ها",component:lazy(() => import("./demos/button"))},
    {id:"fields",label:"خانه‌های فرم",component:lazy(() => import("./demos/field").then(m => ({default:() => <><m.default/><m.FieldStates/></>})))},
    {id:"cards",label:"کارت‌های حساب",component:lazy(() => import("./demos/card"))},
    {id:"badges",label:"نشان‌های وضعیت",component:lazy(() => import("./demos/badge"))},
    {id:"tables",label:"جدول‌ها",component:lazy(() => import("./demos/table"))},
    {id:"dialogs",label:"پنجره‌ها",component:lazy(() => import("./demos/dialog"))},
    {id:"navigation",label:"ناوبری بخش‌ها",component:lazy(() => import("./demos/navigation"))},
    {id:"toasts",label:"پیام‌های کوتاه",component:lazy(() => import("./demos/toast"))},
    {id:"empty-states",label:"حالت خالی",component:lazy(() => import("./demos/empty-state"))},
  ]},
];
export const ALL_ENTRIES = [OVERVIEW_ENTRY, ...NAV_GROUPS.flatMap(group => group.entries)];
if (new Set(ALL_ENTRIES.map(entry => entry.id)).size !== ALL_ENTRIES.length) throw new Error("Duplicate design-system page IDs");
