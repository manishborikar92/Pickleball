'use client';

import { useRef } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  BookOpen, CalendarDays, CalendarRange, Gift, LayoutDashboard, LogOut,
  Menu, Settings, Tags, UserRound, Users, Wallet,
  X, Grid2X2, Plus,
} from "lucide-react";
import { signOutAdminAction, signOutCustomerAction } from "@/lib/actions/auth";
import { VENUE } from "@/config/venue.config";
import { cn } from "@/lib/utils";

const icons = {
  overview: LayoutDashboard, bookings: CalendarDays, schedule: CalendarRange,
  courts: Grid2X2, pricing: Tags, rewards: Gift, users: Users, notifications: Settings,
  wallet: Wallet, profile: UserRound, documentation: BookOpen,
};

const menuItem = "mb-1 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted hover:bg-surface-high [&>svg]:shrink-0";

function Navigation({ links, admin, close }) {
  const path = usePathname();
  return (
    <nav aria-label="Sidebar navigation" className={cn("flex-1 px-3 pt-1.5 pb-5", admin && "lg:pb-0")}>
      {links.map(([group, key, label], index) => {
        const Icon = icons[key];
        const href = (admin ? "/admin/" : "/dashboard/") + key;
        return (
          <div key={key}>
            {links[index - 1]?.[0] !== group && <p className="mx-3 mt-6 mb-2 text-[10px] font-bold tracking-widest text-muted uppercase">{group}</p>}
            <Link
              className={cn(menuItem, "aria-[current=page]:bg-surface-high aria-[current=page]:font-semibold aria-[current=page]:text-accent")}
              href={href} aria-current={path === href ? "page" : undefined} onClick={close} title={label}>
              <Icon size={17} aria-hidden="true" /><span>{label}</span>
            </Link>
          </div>
        );
      })}
      {!admin && <Link href={`/venues/${VENUE.slug}/book`} className={cn(menuItem, "mt-5 border border-line bg-surface-panel text-accent")} onClick={close} title="Book a court">
        <Plus size={17} aria-hidden="true" /><span>Book a court</span>
      </Link>}
    </nav>
  );
}

export function DashboardShell({ admin = false, links, name, role, venue, children }) {
  const panel = cn(
    "flex-col overflow-auto border-r border-line bg-surface [&>form]:m-3 [&>form]:border-t [&>form]:border-line [&>form]:pt-2.5",
    admin && "hide-scrollbar",
  );
  const drawer = useRef(null);
  const account = useRef(null);
  const close = () => drawer.current?.close();
  const signOut = <form action={admin ? signOutAdminAction : signOutCustomerAction}>
    <button className={menuItem} title="Sign Out"><LogOut size={16} aria-hidden="true" /><span>Sign Out</span></button>
  </form>;
  const identity = <div className="flex min-w-0 items-center gap-2.5 text-[13px]">
    <b className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-high text-accent" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</b>
    <div className="hidden sm:block"><strong className="block max-w-[18ch] truncate">{name}</strong><small className="block text-muted capitalize">{role.replaceAll("_", " ")}</small></div>
  </div>;

  return (
    <div className={cn(
      "grid min-h-dvh grid-cols-1 grid-rows-[58px_1fr] wrap-anywhere tabular-nums lg:grid-rows-[64px_1fr]",
      "lg:grid-cols-[238px_minmax(0,1fr)]",
      "[&_:focus-visible]:outline-3 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-accent",
      "[&_:is(button,summary,select)]:cursor-pointer [&_button:disabled]:cursor-not-allowed",
      "[&_:is(button,a,input,select,summary)]:scroll-my-20 motion-reduce:**:transition-none motion-reduce:**:animate-none",
    )}>
      <a href="#workspace" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-surface focus:p-3">Skip to content</a>
      <header className="sticky top-0 z-25 col-span-full flex items-center gap-1.5 border-b border-line bg-surface px-3 lg:grid lg:grid-cols-subgrid lg:gap-0 lg:pr-6 lg:pl-0">
        <button type="button" className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-surface-high lg:hidden" aria-label="Open navigation" onClick={() => drawer.current.showModal()}><Menu size={20} /></button>
        <Link href="/" className="flex items-center gap-1.5 text-[15px] font-bold tracking-tight whitespace-nowrap sm:gap-2.5 sm:text-[17px] lg:self-stretch lg:border-r lg:border-line lg:pl-4.5">
          <Image className="w-[27px] shrink-0 sm:w-[33px]" src="/baseline-logo.svg" alt="" width={33} height={33} priority />Baseline Arena
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-3 lg:pl-6">
          <span className="hidden truncate text-sm text-muted sm:block">{admin ? venue : "Player account"}</span>
          <details className="relative ml-auto shrink-0" ref={account}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) account.current.open = false; }}
            onKeyDown={event => {
              if (event.key === "Escape") {
                account.current.open = false;
                account.current.querySelector("summary").focus();
              }
            }}>
            <summary className="list-none" aria-label="Account menu">{identity}</summary>
            <div className="absolute right-0 top-full mt-3 w-56 rounded-xl border border-line bg-surface p-3 shadow-lg">
              <p className="px-3 py-2 text-sm font-semibold">{name}</p>
              {!admin && <Link href="/dashboard/profile" className={menuItem} onClick={() => { account.current.open = false; }}>
                <UserRound size={16} />Profile settings
              </Link>}
              {signOut}
            </div>
          </details>
        </div>
      </header>
      <aside className={cn(panel, "sticky top-16 hidden h-[calc(100dvh-4rem)] lg:flex")}>
        <Navigation links={links} admin={admin} />
        {signOut}
      </aside>
      <dialog ref={drawer} aria-label="Navigation" className={cn(panel,
        "fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-dvh w-[min(310px,90vw)] text-inherit open:flex backdrop:bg-black/60",
        "[body:has(&[open])]:overflow-hidden"
      )} onClick={e => {
        if (e.target === drawer.current && e.clientX > drawer.current.offsetWidth) close();
      }}>
        <div className="flex items-center justify-between border-b border-line p-3">
          <strong>{admin ? venue : "My account"}</strong>
          <button className="grid size-11 place-items-center" aria-label="Close navigation" onClick={close}><X size={19} /></button>
        </div>
        <Navigation links={links} admin={admin} close={close} />
        {signOut}
      </dialog>
      <main id="workspace" tabIndex={-1} className={cn(
        "min-w-0 scroll-mt-16 px-3.5 pt-5 pb-8 sm:p-[clamp(18px,3vw,44px)]",
        "[&_:is(h2,h3)[id]]:scroll-mt-24 [&_h3]:tracking-tight",
        "[&_h2.text-balance]:text-[clamp(23px,2vw,29px)] [&_h2.text-balance]:leading-tight [&_h2.text-balance]:font-bold",
        "[&_h2.text-balance+p]:mt-1.5 [&_h2.text-balance+p]:text-sm",
        "[&_:is(button:not([role=switch]),a).rounded-full]:rounded-lg",
        "[&_:is(input:not([type=checkbox],[type=radio]),select,textarea)]:rounded-lg",
        "[&_:is(input,select,textarea)]:min-w-0 [&_:is(input,select,textarea)]:max-w-full max-sm:[&_:is(input,select,textarea)]:text-base",
        "max-sm:[&_form[method=get]>*]:w-full max-sm:[&_input[type=date]]:w-full",
        "[&_thead]:bg-surface-soft [&_tbody_tr:hover]:bg-surface-high [&_td]:text-[13px]",
        "[&_th]:wrap-normal [&_th]:break-normal [&_th]:text-xs max-[1150px]:[&_:is(th,td)]:px-3",
      )}>
        <div className="mx-auto min-w-0 max-w-[1500px]">{children}</div>
      </main>
    </div>
  );
}
