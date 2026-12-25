"use client";

import { useState } from "react";
import { Button, Card, FormField, Select } from "@/components/shared";
import { ManagerSurface } from "./ManagerSurface";
import { AdminAccountsManager } from "./AdminAccountsManager";
import { CustomerManager } from "./CustomerManager";

export function UsersManager({ venues, actorId }) {
  const [venueId, setVenueId] = useState(venues[0]?.venueId);
  const venue = venues.find((entry) => entry.venueId === venueId);
  return (
    <ManagerSurface title="Users" description={venue?.venueName || "Manage access"}>
      <div className="min-w-0 space-y-4 md:min-h-0 md:overflow-y-auto md:pr-2">
        {venues.length > 1 && <FormField label="Venue">{(id) => <Select id={id} value={venueId} onChange={(event) => setVenueId(event.target.value)}>{venues.map((item) => <option key={item.venueId} value={item.venueId}>{item.venueName}</option>)}</Select>}</FormField>}
        {venue ? <VenueUsers key={venueId} venue={venue} actorId={actorId} /> : <Card className="p-5">You do not have user management access at a venue.</Card>}
      </div>
    </ManagerSurface>
  );
}

function VenueUsers({ venue, actorId }) {
  const canAccounts = venue.permissions.includes("manage_courts");
  const canCustomers = venue.permissions.includes("manage_bookings");
  const [view, setView] = useState(canAccounts ? "accounts" : "customers");
  return <>
    <div className="flex w-fit flex-wrap gap-1 rounded-xl border border-line bg-surface p-1" role="group" aria-label="User management sections">
      {canCustomers && <Button type="button" aria-pressed={view === "customers"} variant={view === "customers" ? "primary" : "secondary"} onClick={() => setView("customers")}>Customers</Button>}
      {canAccounts && <Button type="button" aria-pressed={view === "accounts"} variant={view === "accounts" ? "primary" : "secondary"} onClick={() => setView("accounts")}>Administrator accounts</Button>}
    </div>
    {view === "accounts" ? <AdminAccountsManager venue={venue} actorId={actorId} /> : canCustomers ? <CustomerManager venue={venue} /> : <Card className="p-5">Customer lookup requires Manage Bookings permission.</Card>}
  </>;
}
