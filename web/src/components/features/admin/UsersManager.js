"use client";

import { useRouter } from "next/navigation";
import { Card, FormField, Select } from "@/components/shared";
import { adminTabs } from "@/lib/admin-navigation";
import { ManagerSurface } from "./ManagerSurface";
import { AdminTabs } from "./AdminTabs";
import { AdminAccountsManager } from "./AdminAccountsManager";
import { CustomerManager } from "./CustomerManager";

export function UsersManager({ venues, actorId, params }) {
  const router = useRouter();
  const venue = venues.find(entry => entry.venueId === params.venue) || venues[0];
  if (!venue) return <Card>You do not have user management access at a venue.</Card>;
  const { tabs, activeTab } = adminTabs("users", venue.permissions, params.tab);
  const navigate = (id, tab) => {
    if (id !== venue.venueId && document.querySelector("form[data-admin-dirty]:not(details:not([open]) form)") && !window.confirm("Discard unsaved changes?")) return;
    router.push("/admin/users?" + new URLSearchParams({ tab, ...(venues.length > 1 && { venue: id }) }));
  };
  return (
    <ManagerSurface title="People" description={venue.venueName}>
      <div className="space-y-4">
        {venues.length > 1 && <FormField label="Venue">{id => <Select id={id} value={venue.venueId}
          onChange={event => navigate(event.target.value, activeTab)}>
          {venues.map(item => <option key={item.venueId} value={item.venueId}>{item.venueName}</option>)}
        </Select>}</FormField>}
        <AdminTabs {...{ tabs, activeTab }} label="People" onSelect={tab => navigate(venue.venueId, tab)}>
          <div className="space-y-4" key={venue.venueId}>
            {activeTab === "accounts" ? <AdminAccountsManager {...{ venue, actorId, params }} /> : <CustomerManager venue={venue} />}
          </div>
        </AdminTabs>
      </div>
    </ManagerSurface>
  );
}
