import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useHandplockatAdminData } from "./useHandplockatAdminData";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";

const FEATURED_LISTINGS_STORAGE_KEY = "handplockat_featured_ids";

const LISTING_STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  available: "Tillgänglig",
  reserved: "Reserverad",
  sold: "Såld",
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: "Väntande",
  reserved: "Reserverad",
  cancelled: "Avbruten",
  completed: "Slutförd",
};

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-blue-100 text-blue-800",
  available: "bg-green-100 text-green-800",
  reserved: "bg-yellow-100 text-yellow-800",
  sold: "bg-gray-100 text-gray-600",
  pending: "bg-amber-100 text-amber-800",
  cancelled: "bg-red-100 text-red-700",
  completed: "bg-emerald-100 text-emerald-800",
};

type SortDirection = "asc" | "desc";

type ListingSortKey =
  | "title"
  | "price"
  | "status"
  | "area"
  | "pickupDeadline"
  | "updated";

type InterestSortKey =
  | "category"
  | "wish"
  | "budget"
  | "area"
  | "contact"
  | "created";

type OrderSortKey =
  | "object"
  | "buyer"
  | "type"
  | "status"
  | "emailStatus"
  | "created";

function formatSek(val: number) {
  return new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 }).format(val) + " kr";
}

function parseField(message: string | null | undefined, label: string): string | null {
  const prefix = `${label}:`;
  const line = String(message || "")
    .split("\n")
    .map((v) => v.trim())
    .find((v) => v.startsWith(prefix));
  if (!line) return null;
  const value = line.slice(prefix.length).trim();
  return value || null;
}

function maskEmail(value: string | null | undefined): string {
  const email = String(value || "").trim();
  if (!email || !email.includes("@")) return "-";
  const [name, domain] = email.split("@");
  const safeName = name.length <= 2 ? `${name[0] || "*"}*` : `${name.slice(0, 2)}***`;
  return `${safeName}@${domain}`;
}

function maskPhone(value: string | null | undefined): string {
  const phone = String(value || "").trim();
  if (!phone) return "-";
  const clean = phone.replace(/\s+/g, "");
  if (clean.length <= 4) return "***";
  return `${clean.slice(0, 3)}***${clean.slice(-2)}`;
}

function getTimeValue(value: string | null | undefined): number {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function compareText(a: string | null | undefined, b: string | null | undefined) {
  return String(a || "").localeCompare(String(b || ""), "sv-SE", { sensitivity: "base" });
}

function compareNumber(a: number | null | undefined, b: number | null | undefined) {
  return (a ?? 0) - (b ?? 0);
}

function sortResult(result: number, direction: SortDirection) {
  return direction === "asc" ? result : -result;
}

function SortableHeader({
  label,
  active,
  direction,
  onClick,
  className = "",
}: {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  className?: string;
}) {
  return (
    <th className={`p-3 ${className}`}>
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 font-semibold hover:underline"
      >
        <span>{label}</span>
        <span className="text-xs text-muted-foreground">
          {active ? (direction === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

export default function AdminHandplockatDashboard() {
  const { loading, error, kpi, listings, orders, purchaseInterests, reload } = useHandplockatAdminData();
  const { customer } = useAuth();
  const navigate = useNavigate();

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusUpdating, setStatusUpdating] = useState<string | null>(null);
  const [orderStatusUpdating, setOrderStatusUpdating] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; title: string } | null>(null);
  const [pickupDeadlineEditing, setPickupDeadlineEditing] = useState<string | null>(null);
  const [pickupDeadlineValue, setPickupDeadlineValue] = useState("");
  const [interestDeletingId, setInterestDeletingId] = useState<string | null>(null);
  const [interestStatusUpdatingId, setInterestStatusUpdatingId] = useState<string | null>(null);
  const [editingInterestId, setEditingInterestId] = useState<string | null>(null);
  const [interestSaving, setInterestSaving] = useState(false);
  const [interestDraft, setInterestDraft] = useState<{
    category: string;
    budgetSek: string;
    area: string;
    wish: string;
  }>({ category: "", budgetSek: "", area: "", wish: "" });

  const [showPersonalData, setShowPersonalData] = useState(false);
  const [hideSold, setHideSold] = useState(false);
  const [showArchivedListings, setShowArchivedListings] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [featuredIds, setFeaturedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FEATURED_LISTINGS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });
  const [archivedSoldIds, setArchivedSoldIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("handplockat_admin_archived_sold_ids");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  const [listingSort, setListingSort] = useState<{
    key: ListingSortKey;
    direction: SortDirection;
  }>({ key: "updated", direction: "desc" });

  const [interestSort, setInterestSort] = useState<{
    key: InterestSortKey;
    direction: SortDirection;
  }>({ key: "created", direction: "desc" });

  const [orderSort, setOrderSort] = useState<{
    key: OrderSortKey;
    direction: SortDirection;
  }>({ key: "created", direction: "desc" });

  useEffect(() => {
    try {
      localStorage.setItem(FEATURED_LISTINGS_STORAGE_KEY, JSON.stringify(featuredIds));
    } catch {
      // ignore storage errors
    }
  }, [featuredIds]);

  useEffect(() => {
    try {
      localStorage.setItem("handplockat_admin_archived_sold_ids", JSON.stringify(archivedSoldIds));
    } catch {
      // ignore storage errors
    }
  }, [archivedSoldIds]);

  function toggleFeatured(id: string) {
    setFeaturedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }

      return [...prev, id];
    });
  }

  function toggleListingSort(key: ListingSortKey) {
    setListingSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "updated" ? "desc" : "asc" }
    );
  }

  function toggleInterestSort(key: InterestSortKey) {
    setInterestSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "created" ? "desc" : "asc" }
    );
  }

  function toggleOrderSort(key: OrderSortKey) {
    setOrderSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "created" ? "desc" : "asc" }
    );
  }

  async function handleStatusChange(id: string, newStatus: string) {
    setStatusUpdating(id);
    const { error } = await supabase
      .from("handplockat_listings")
      .update({ status: newStatus })
      .eq("id", id);

    if (error) alert("Kunde inte uppdatera status: " + error.message);
    else reload();

    setStatusUpdating(null);
  }

  function startPickupDeadlineEdit(id: string, currentValue: string | null) {
    setPickupDeadlineEditing(id);
    setPickupDeadlineValue(currentValue ? new Date(currentValue).toISOString().slice(0, 10) : "");
  }

  async function savePickupDeadlineEdit(id: string) {
    const value = pickupDeadlineValue.trim();
    const { error } = await supabase
      .from("handplockat_listings")
      .update({ pickup_deadline_at: value || null })
      .eq("id", id);

    if (error) alert("Kunde inte uppdatera hämtdatum: " + error.message);
    else reload();

    setPickupDeadlineEditing(null);
    setPickupDeadlineValue("");
  }

  function cancelPickupDeadlineEdit() {
    setPickupDeadlineEditing(null);
    setPickupDeadlineValue("");
  }

  async function handleOrderStatusChange(id: string, newStatus: string) {
    setOrderStatusUpdating(id);
    const { error } = await supabase
      .from("handplockat_orders")
      .update({ status: newStatus })
      .eq("id", id);

    if (error) alert("Kunde inte uppdatera orderstatus: " + error.message);
    else reload();

    setOrderStatusUpdating(null);
  }

  async function handleDeletePurchaseInterest(id: string) {
    const ok = window.confirm("Ta bort denna köpförfrågan?");
    if (!ok) return;

    setInterestDeletingId(id);
    const { error } = await supabase.from("contact_requests").delete().eq("id", id);

    if (error) {
      alert("Kunde inte ta bort köpförfrågan: " + error.message);
    } else {
      reload();
    }

    setInterestDeletingId(null);
  }

  async function handleMarkPurchaseInterestContacted(id: string) {
    setInterestStatusUpdatingId(id);
    const { error } = await supabase
      .from("contact_requests")
      .update({ status: "contacted", updated_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      alert("Kunde inte markera köpförfrågan som kontaktad: " + error.message);
    } else {
      reload();
    }

    setInterestStatusUpdatingId(null);
  }

  function startEditPurchaseInterest(item: any) {
    setEditingInterestId(String(item.id));
    setInterestDraft({
      category: parseField(item.message, "Kategori") || "",
      budgetSek: parseField(item.message, "Budget (SEK)") || "",
      area: parseField(item.message, "Område") || "",
      wish: parseField(item.message, "Önskemål") || "",
    });
  }

  async function savePurchaseInterest(item: any) {
    setInterestSaving(true);

    const imagePath = parseField(item.message, "Bild (intern path)");
    const imageFile = parseField(item.message, "Bildefil");

    const nextMessage = [
      "[Köpintresse Handplockat]",
      interestDraft.category.trim() ? `Kategori: ${interestDraft.category.trim()}` : "",
      interestDraft.budgetSek.trim() ? `Budget (SEK): ${interestDraft.budgetSek.trim()}` : "",
      interestDraft.area.trim() ? `Område: ${interestDraft.area.trim()}` : "",
      interestDraft.wish.trim() ? `Önskemål: ${interestDraft.wish.trim()}` : "",
      imagePath ? `Bild (intern path): ${imagePath}` : "",
      imageFile ? `Bildefil: ${imageFile}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const { error } = await supabase
      .from("contact_requests")
      .update({ message: nextMessage, updated_at: new Date().toISOString() })
      .eq("id", item.id);

    if (error) {
      alert("Kunde inte spara köpförfrågan: " + error.message);
    } else {
      setEditingInterestId(null);
      reload();
    }

    setInterestSaving(false);
  }

  function toggleArchiveSold(id: string) {
    setArchivedSoldIds((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]
    );
  }

  function isListingArchived(listing: any) {
    return Boolean(listing.archived_at) ||
      (listing.status === "sold" && archivedSoldIds.includes(String(listing.id)));
  }

  const visibleListings = useMemo(() => {
    let next = [...listings];

    const statusRank: Record<string, number> = {
      draft: 1,
      available: 2,
      reserved: 3,
      sold: 4,
    };

    if (hideSold) {
      next = next.filter((l) => l.status !== "sold");
    }

    if (!showArchivedListings) {
      next = next.filter((listing) => !isListingArchived(listing));
    }

    next.sort((a, b) => {
      let result = 0;

      if (listingSort.key === "title") {
        result = compareText(a?.title, b?.title);
      } else if (listingSort.key === "price") {
        result = compareNumber(a?.price_sek, b?.price_sek);
      } else if (listingSort.key === "status") {
        const aRank = statusRank[String(a?.status || "")] ?? 99;
        const bRank = statusRank[String(b?.status || "")] ?? 99;
        result = aRank - bRank || compareText(a?.title, b?.title);
      } else if (listingSort.key === "area") {
        result = compareText(a?.pickup_area, b?.pickup_area) || compareText(a?.title, b?.title);
      } else if (listingSort.key === "pickupDeadline") {
        const aTime = getTimeValue(a?.pickup_deadline_at);
        const bTime = getTimeValue(b?.pickup_deadline_at);
        result = aTime - bTime || compareText(a?.title, b?.title);
      } else if (listingSort.key === "updated") {
        const aTime = getTimeValue(a?.updated_at || a?.created_at);
        const bTime = getTimeValue(b?.updated_at || b?.created_at);
        result = aTime - bTime || compareText(a?.title, b?.title);
      }

      return sortResult(result, listingSort.direction);
    });

    return next;
  }, [listings, hideSold, showArchivedListings, archivedSoldIds, listingSort]);

  const visiblePurchaseInterests = useMemo(() => {
    const next = [...purchaseInterests];

    next.sort((a: any, b: any) => {
      const aCategory = parseField(a?.message, "Kategori") || "";
      const bCategory = parseField(b?.message, "Kategori") || "";
      const aWish = parseField(a?.message, "Önskemål") || "";
      const bWish = parseField(b?.message, "Önskemål") || "";
      const aBudget = Number(parseField(a?.message, "Budget (SEK)") || 0);
      const bBudget = Number(parseField(b?.message, "Budget (SEK)") || 0);
      const aArea = parseField(a?.message, "Område") || "";
      const bArea = parseField(b?.message, "Område") || "";
      const aContact =
        String(a?.name || "").trim() ||
        `${String(a?.firstname || "").trim()} ${String(a?.lastname || "").trim()}`.trim() ||
        "";
      const bContact =
        String(b?.name || "").trim() ||
        `${String(b?.firstname || "").trim()} ${String(b?.lastname || "").trim()}`.trim() ||
        "";
      const aCreated = getTimeValue(a?.created_at);
      const bCreated = getTimeValue(b?.created_at);

      let result = 0;

      if (interestSort.key === "category") {
        result = compareText(aCategory, bCategory);
      } else if (interestSort.key === "wish") {
        result = compareText(aWish, bWish);
      } else if (interestSort.key === "budget") {
        result = compareNumber(aBudget, bBudget);
      } else if (interestSort.key === "area") {
        result = compareText(aArea, bArea);
      } else if (interestSort.key === "contact") {
        result = compareText(aContact, bContact);
      } else if (interestSort.key === "created") {
        result = aCreated - bCreated;
      }

      return sortResult(result, interestSort.direction);
    });

    return next;
  }, [purchaseInterests, interestSort]);

  const visibleOrders = useMemo(() => {
    const next = [...orders];

    const statusRank: Record<string, number> = {
      pending: 1,
      reserved: 2,
      cancelled: 3,
      completed: 4,
    };

    next.sort((a: any, b: any) => {
      const aObject = a?.listing?.title ?? a?.listing_id ?? "";
      const bObject = b?.listing?.title ?? b?.listing_id ?? "";

      const aBuyer = a?.buyer_name ?? "";
      const bBuyer = b?.buyer_name ?? "";

      const aTypeLabel = a?.order_type === "price_offer" ? "Prisförslag" : "Direktköp";
      const bTypeLabel = b?.order_type === "price_offer" ? "Prisförslag" : "Direktköp";

      const aStatus = statusRank[String(a?.status || "")] ?? 99;
      const bStatus = statusRank[String(b?.status || "")] ?? 99;

      const aEmailScore =
        (a?.admin_email_sent_at ? 1 : 0) +
        (a?.buyer_email_sent_at ? 1 : 0) -
        (a?.email_last_error ? 2 : 0);
      const bEmailScore =
        (b?.admin_email_sent_at ? 1 : 0) +
        (b?.buyer_email_sent_at ? 1 : 0) -
        (b?.email_last_error ? 2 : 0);

      const aCreated = getTimeValue(a?.created_at);
      const bCreated = getTimeValue(b?.created_at);

      let result = 0;

      if (orderSort.key === "object") {
        result = compareText(aObject, bObject);
      } else if (orderSort.key === "buyer") {
        result = compareText(aBuyer, bBuyer);
      } else if (orderSort.key === "type") {
        result = compareText(aTypeLabel, bTypeLabel);
      } else if (orderSort.key === "status") {
        result = aStatus - bStatus || compareText(aBuyer, bBuyer);
      } else if (orderSort.key === "emailStatus") {
        result = compareNumber(aEmailScore, bEmailScore);
      } else if (orderSort.key === "created") {
        result = aCreated - bCreated;
      }

      return sortResult(result, orderSort.direction);
    });

    return next;
  }, [orders, orderSort]);

  async function handleDelete(id: string) {
    setDeletingId(id);

    const { error } = await supabase
      .from("handplockat_listings")
      .delete()
      .eq("id", id);

    if (error) alert("Kunde inte ta bort: " + error.message);
    else reload();

    setDeletingId(null);
    setConfirmDelete(null);
  }

  async function handleArchiveListing(listing: any) {
    const id = String(listing.id);
    const isLegacyArchived = listing.status === "sold" && archivedSoldIds.includes(id);

    if (isLegacyArchived && !listing.archived_at) {
      toggleArchiveSold(id);
      return;
    }

    const isArchived = Boolean(listing.archived_at);
    setArchivingId(id);

    try {
      const { error } = await supabase
        .from("handplockat_listings")
        .update({ archived_at: isArchived ? null : new Date().toISOString() })
        .eq("id", id);

      if (error) {
        alert(`Kunde inte ${isArchived ? "återställa" : "arkivera"} annons: ${error.message}`);
        return;
      }

      if (isLegacyArchived) toggleArchiveSold(id);
      reload();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Okänt fel";
      alert(`Kunde inte ${isArchived ? "återställa" : "arkivera"} annons: ${message}`);
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-7xl">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Handplockat Admin</h1>
        <div className="flex gap-3">
          <button
            onClick={() => navigate("/adminportal")}
            className="bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold px-5 py-2 rounded-lg transition"
          >
            Tillbaka till adminportalen
          </button>
          <button
            onClick={() => navigate("/admin/handplockat/skapa")}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2 rounded-lg transition"
          >
            + Skapa ny annons
          </button>
          <a
            href="/handplockat"
            target="_blank"
            rel="noopener noreferrer"
            className="bg-yellow-400 hover:bg-yellow-300 text-black font-semibold px-5 py-2 rounded-lg transition shadow"
          >
            Publik Handplockat-sida
          </a>
        </div>
      </div>

      {loading && <div className="p-8 text-center text-muted-foreground">Laddar data...</div>}
      {error && <div className="p-8 text-center text-red-600">{error}</div>}

      {!loading && !error && (
        <>
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-5 mb-10">
            {[
              { label: "Utkast", value: kpi?.draft },
              { label: "Tillgängliga", value: kpi?.available },
              { label: "Reserverade", value: kpi?.reserved },
              { label: "Sålda", value: kpi?.sold },
              {
                label: "Sålt värde (30 dagar)",
                value: kpi?.sold_sum_30d ? formatSek(kpi.sold_sum_30d) : "0 kr",
              },
            ].map(({ label, value }) => (
              <div key={label} className="rounded-xl bg-card p-5 shadow border">
                <div className="text-sm text-muted-foreground mb-1">{label}</div>
                <div className="text-2xl font-bold">{value ?? "-"}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-col">
          <div className="mb-12 order-2">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-xl font-semibold">Objekt ({visibleListings.length})</h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setHideSold((v) => !v)}
                  className="text-sm border rounded px-3 py-1 hover:bg-muted"
                >
                  {hideSold ? "Visa sålda" : "Dölj sålda"}
                </button>

                <button
                  onClick={() => setShowArchivedListings((v) => !v)}
                  className="text-sm border rounded px-3 py-1 hover:bg-muted"
                >
                  {showArchivedListings ? "Dölj arkiverade" : "Visa arkiverade"}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border shadow-sm">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-muted text-left">
                    <th className="p-3">Bild</th>
                    <SortableHeader
                      label="Titel"
                      active={listingSort.key === "title"}
                      direction={listingSort.direction}
                      onClick={() => toggleListingSort("title")}
                    />
                    <SortableHeader
                      label="Pris"
                      active={listingSort.key === "price"}
                      direction={listingSort.direction}
                      onClick={() => toggleListingSort("price")}
                    />
                    <SortableHeader
                      label="Status"
                      active={listingSort.key === "status"}
                      direction={listingSort.direction}
                      onClick={() => toggleListingSort("status")}
                    />
                    <SortableHeader
                      label="Område"
                      active={listingSort.key === "area"}
                      direction={listingSort.direction}
                      onClick={() => toggleListingSort("area")}
                    />
                    <SortableHeader
                      label="Hämta senast"
                      active={listingSort.key === "pickupDeadline"}
                      direction={listingSort.direction}
                      onClick={() => toggleListingSort("pickupDeadline")}
                    />
                    <SortableHeader
                      label="Uppdaterad"
                      active={listingSort.key === "updated"}
                      direction={listingSort.direction}
                      onClick={() => toggleListingSort("updated")}
                    />
                    <th className="p-3">Åtgärder</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleListings.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-muted-foreground">
                        Inga annonser ännu
                      </td>
                    </tr>
                  )}

                  {visibleListings.map((l) => (
                    <tr key={l.id} className="border-t hover:bg-muted/40 transition">
                      <td className="p-3">
                        {l.image_cutout ? (
                          <img src={l.image_cutout} alt="" className="h-12 w-12 object-cover rounded" />
                        ) : (
                          <div className="h-12 w-12 bg-muted rounded flex items-center justify-center text-muted-foreground text-xs">
                            Ingen
                          </div>
                        )}
                      </td>

                      <td className="p-3 font-medium max-w-[160px]">
                        <button
                          className="text-left hover:underline text-blue-700"
                          onClick={() => navigate(`/handplockat/${l.id}`)}
                        >
                          {l.title}
                        </button>
                      </td>

                      <td className="p-3 whitespace-nowrap">
                        {l.price_sek ? formatSek(l.price_sek) : "-"}
                      </td>

                      <td className="p-3">
                        <select
                          value={l.status}
                          disabled={statusUpdating === l.id}
                          onChange={(e) => handleStatusChange(l.id, e.target.value)}
                          className={`text-xs font-semibold px-2 py-1 rounded border cursor-pointer ${STATUS_COLORS[l.status] ?? "bg-gray-100"}`}
                        >
                          {Object.entries(LISTING_STATUS_LABELS).map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="p-3 text-muted-foreground">{l.pickup_area ?? "-"}</td>

                      <td className="p-3 text-muted-foreground whitespace-nowrap">
                        {pickupDeadlineEditing === l.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              value={pickupDeadlineValue}
                              onChange={(e) => setPickupDeadlineValue(e.target.value)}
                              className="text-xs border rounded px-2 py-1"
                              autoFocus
                            />
                            <button
                              onClick={() => savePickupDeadlineEdit(l.id)}
                              className="text-green-600 hover:text-green-800 text-xs"
                            >
                              ✓
                            </button>
                            <button
                              onClick={cancelPickupDeadlineEdit}
                              className="text-red-600 hover:text-red-800 text-xs"
                            >
                              ✕
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => startPickupDeadlineEdit(l.id, l.pickup_deadline_at)}
                              className="text-blue-600 hover:text-blue-800 underline text-xs"
                            >
                              {l.pickup_deadline_at
                                ? new Date(l.pickup_deadline_at).toLocaleDateString("sv-SE")
                                : "Sätt datum"}
                            </button>
                            {!l.pickup_deadline_at && (
                              <button
                                onClick={() => {
                                  const oneMonthFromNow = new Date();
                                  oneMonthFromNow.setMonth(oneMonthFromNow.getMonth() + 1);
                                  const dateStr = oneMonthFromNow.toISOString().slice(0, 10);
                                  setPickupDeadlineEditing(l.id);
                                  setPickupDeadlineValue(dateStr);
                                }}
                                className="text-green-600 hover:text-green-800 text-xs ml-1"
                                title="Sätt till 1 månad fram"
                              >
                                +1M
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-muted-foreground whitespace-nowrap">
                        {l.updated_at
                          ? new Date(l.updated_at).toLocaleString("sv-SE", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })
                          : l.created_at
                          ? new Date(l.created_at).toLocaleString("sv-SE", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })
                          : "-"}
                      </td>

                      <td className="p-3">
                        <div className="flex flex-col gap-2">
                          <button
                            onClick={() => toggleFeatured(String(l.id))}
                            className={
                              featuredIds.includes(String(l.id))
                                ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-xs font-semibold px-3 py-1.5 rounded transition"
                                : "bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold px-3 py-1.5 rounded transition"
                            }
                          >
                            {featuredIds.includes(String(l.id)) ? "Ta bort från carousel" : "Visa i carousel"}
                          </button>

                          <div className="flex gap-2">
                            <button
                              onClick={() => navigate(`/admin/handplockat/${l.id}/redigera`)}
                              className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold px-3 py-1.5 rounded transition"
                            >
                              Redigera
                            </button>

                            <button
                              onClick={() => setConfirmDelete({ id: l.id, title: l.title })}
                              disabled={deletingId === l.id}
                              className="bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold px-3 py-1.5 rounded transition"
                            >
                              {deletingId === l.id ? "..." : "Ta bort"}
                            </button>

                            <button
                              onClick={() => handleArchiveListing(l)}
                              disabled={archivingId === String(l.id)}
                              className="bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 text-xs font-semibold px-3 py-1.5 rounded transition disabled:opacity-50"
                            >
                              {archivingId === String(l.id)
                                ? "..."
                                : isListingArchived(l)
                                ? "Återställ"
                                : "Arkivera"}
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mb-12 order-1">
            <h2 className="text-xl font-semibold mb-4">
              Köpförfrågningar ({visiblePurchaseInterests.length})
            </h2>

            <div className="overflow-x-auto rounded-lg border shadow-sm">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-muted text-left">
                    <SortableHeader
                      label="Kategori"
                      active={interestSort.key === "category"}
                      direction={interestSort.direction}
                      onClick={() => toggleInterestSort("category")}
                    />
                    <SortableHeader
                      label="Önskemål"
                      active={interestSort.key === "wish"}
                      direction={interestSort.direction}
                      onClick={() => toggleInterestSort("wish")}
                    />
                    <SortableHeader
                      label="Budget"
                      active={interestSort.key === "budget"}
                      direction={interestSort.direction}
                      onClick={() => toggleInterestSort("budget")}
                    />
                    <SortableHeader
                      label="Område"
                      active={interestSort.key === "area"}
                      direction={interestSort.direction}
                      onClick={() => toggleInterestSort("area")}
                    />
                    <SortableHeader
                      label="Kontakt"
                      active={interestSort.key === "contact"}
                      direction={interestSort.direction}
                      onClick={() => toggleInterestSort("contact")}
                    />
                    <SortableHeader
                      label="Skapad"
                      active={interestSort.key === "created"}
                      direction={interestSort.direction}
                      onClick={() => toggleInterestSort("created")}
                    />
                  </tr>
                </thead>
                <tbody>
                  {visiblePurchaseInterests.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-muted-foreground">
                        Inga köpförfrågningar ännu
                      </td>
                    </tr>
                  )}

                  {visiblePurchaseInterests.map((item: any) => {
                    const category = parseField(item.message, "Kategori") || "-";
                    const wish = parseField(item.message, "Önskemål") || "-";
                    const budget = parseField(item.message, "Budget (SEK)") || "-";
                    const area = parseField(item.message, "Område") || "-";
                    const isEditing = editingInterestId === String(item.id);
                    const fullName =
                      String(item?.name || "").trim() ||
                      `${String(item?.firstname || "").trim()} ${String(item?.lastname || "").trim()}`.trim() ||
                      "-";

                    return (
                      <tr key={item.id} className="border-t hover:bg-muted/40 transition">
                        <td className="p-3">
                          {isEditing ? (
                            <input
                              value={interestDraft.category}
                              onChange={(e) =>
                                setInterestDraft((prev) => ({ ...prev, category: e.target.value }))
                              }
                              className="w-full rounded border px-2 py-1 text-sm"
                              placeholder="Kategori"
                            />
                          ) : (
                            category
                          )}
                        </td>

                        <td className="p-3 max-w-[340px] text-muted-foreground whitespace-pre-line">
                          {isEditing ? (
                            <textarea
                              value={interestDraft.wish}
                              onChange={(e) =>
                                setInterestDraft((prev) => ({ ...prev, wish: e.target.value }))
                              }
                              className="w-full rounded border px-2 py-1 text-sm min-h-[70px]"
                              placeholder="Önskemål"
                            />
                          ) : (
                            wish
                          )}
                        </td>

                        <td className="p-3 whitespace-nowrap">
                          {isEditing ? (
                            <input
                              value={interestDraft.budgetSek}
                              onChange={(e) =>
                                setInterestDraft((prev) => ({ ...prev, budgetSek: e.target.value }))
                              }
                              className="w-full rounded border px-2 py-1 text-sm"
                              placeholder="Budget"
                            />
                          ) : budget !== "-" ? (
                            `${budget} kr`
                          ) : (
                            "-"
                          )}
                        </td>

                        <td className="p-3">
                          {isEditing ? (
                            <input
                              value={interestDraft.area}
                              onChange={(e) =>
                                setInterestDraft((prev) => ({ ...prev, area: e.target.value }))
                              }
                              className="w-full rounded border px-2 py-1 text-sm"
                              placeholder="Område"
                            />
                          ) : (
                            area
                          )}
                        </td>

                        <td className="p-3">
                          <div>{fullName}</div>
                          <div className="text-xs text-muted-foreground">
                            {showPersonalData && customer?.is_admin ? (item.email || "-") : maskEmail(item.email)}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {showPersonalData && customer?.is_admin ? (item.phone || "-") : maskPhone(item.phone)}
                          </div>
                        </td>

                        <td className="p-3 text-muted-foreground whitespace-nowrap">
                          {item.created_at
                            ? new Date(item.created_at).toLocaleString("sv-SE", {
                                dateStyle: "short",
                                timeStyle: "short",
                              })
                            : "-"}

                          <div className="mt-2 flex gap-2">
                            {isEditing ? (
                              <>
                                <button
                                  onClick={() => savePurchaseInterest(item)}
                                  disabled={interestSaving}
                                  className="bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 text-xs font-semibold px-2 py-1 rounded"
                                >
                                  {interestSaving ? "Sparar..." : "Spara"}
                                </button>
                                <button
                                  onClick={() => setEditingInterestId(null)}
                                  className="bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 text-xs font-semibold px-2 py-1 rounded"
                                >
                                  Avbryt
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => startEditPurchaseInterest(item)}
                                  className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold px-2 py-1 rounded"
                                >
                                  Redigera
                                </button>
                                <button
                                  onClick={() => handleDeletePurchaseInterest(String(item.id))}
                                  disabled={interestDeletingId === String(item.id)}
                                  className="bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold px-2 py-1 rounded"
                                >
                                  {interestDeletingId === String(item.id) ? "Tar bort..." : "Ta bort"}
                                </button>
                                <button
                                  onClick={() => handleMarkPurchaseInterestContacted(String(item.id))}
                                  disabled={interestStatusUpdatingId === String(item.id)}
                                  className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold px-2 py-1 rounded"
                                >
                                  {interestStatusUpdatingId === String(item.id) ? "Sparar..." : "Kontaktad"}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="order-3">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-xl font-semibold">Orders ({visibleOrders.length})</h2>
              <button
                onClick={() => setShowPersonalData((v) => !v)}
                className="text-sm border rounded px-3 py-1 hover:bg-muted"
              >
                {showPersonalData ? "Dölj personuppgifter" : "Visa personuppgifter"}
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border shadow-sm">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-muted text-left">
                    <SortableHeader
                      label="Objekt"
                      active={orderSort.key === "object"}
                      direction={orderSort.direction}
                      onClick={() => toggleOrderSort("object")}
                    />
                    <SortableHeader
                      label="Köpare"
                      active={orderSort.key === "buyer"}
                      direction={orderSort.direction}
                      onClick={() => toggleOrderSort("buyer")}
                    />
                    <SortableHeader
                      label="Status"
                      active={orderSort.key === "status"}
                      direction={orderSort.direction}
                      onClick={() => toggleOrderSort("status")}
                    />
                    <SortableHeader
                      label="E-post status"
                      active={orderSort.key === "emailStatus"}
                      direction={orderSort.direction}
                      onClick={() => toggleOrderSort("emailStatus")}
                    />
                    <SortableHeader
                      label="Skapad"
                      active={orderSort.key === "created"}
                      direction={orderSort.direction}
                      onClick={() => toggleOrderSort("created")}
                    />
                  </tr>
                </thead>
                <tbody>
                  {visibleOrders.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted-foreground">
                        Inga orders ännu
                      </td>
                    </tr>
                  )}

                  {visibleOrders.map((o: any) => (
                    <tr key={o.id} className="border-t hover:bg-muted/40 transition">
                      <td className="p-3 font-medium">
                        <button
                          className="hover:underline text-blue-700 text-left"
                          onClick={() => navigate(`/handplockat/${o.listing_id}`)}
                        >
                          {o.listing?.title ?? o.listing_id}
                        </button>
                      </td>

                      <td className="p-3">
                        <div>{o.buyer_name ?? "-"}</div>
                        <div className="text-xs text-muted-foreground">
                          {o.order_type === "price_offer" ? "Prisförslag" : "Direktköp"}
                          {o.order_type === "price_offer" && o.offered_price_sek
                            ? ` • ${o.offered_price_sek} kr`
                            : ""}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {showPersonalData && customer?.is_admin ? (o.buyer_email || "-") : maskEmail(o.buyer_email)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {showPersonalData && customer?.is_admin ? (o.buyer_phone || "-") : maskPhone(o.buyer_phone)}
                        </div>
                      </td>

                      <td className="p-3">
                        <select
                          value={o.status}
                          disabled={orderStatusUpdating === o.id}
                          onChange={(e) => handleOrderStatusChange(o.id, e.target.value)}
                          className={`text-xs font-semibold px-2 py-1 rounded border cursor-pointer ${STATUS_COLORS[o.status] ?? "bg-gray-100"}`}
                        >
                          {Object.entries(ORDER_STATUS_LABELS).map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="p-3 text-xs space-y-0.5">
                        <div className={o.admin_email_sent_at ? "text-green-700" : "text-muted-foreground"}>
                          {o.admin_email_sent_at ? "✓ Adminmail skickad" : "– Adminmail ej skickad"}
                        </div>
                        <div className={o.buyer_email_sent_at ? "text-green-700" : "text-muted-foreground"}>
                          {o.buyer_email_sent_at ? "✓ Köparmail skickad" : "– Köparmail ej skickad"}
                        </div>
                        {o.email_last_error && (
                          <div className="text-red-600">⚠ {o.email_last_error}</div>
                        )}
                      </td>

                      <td className="p-3 text-muted-foreground whitespace-nowrap">
                        {o.created_at
                          ? new Date(o.created_at).toLocaleString("sv-SE", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })
                          : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          </div>
        </>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-sm w-full mx-4">
            <h3 className="text-lg font-bold mb-2">Ta bort annons?</h3>
            <p className="text-muted-foreground mb-6">
              Är du säker på att du vill ta bort <strong>"{confirmDelete.title}"</strong>? Detta går inte att ångra.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 border rounded-lg hover:bg-muted transition text-sm font-medium"
              >
                Avbryt
              </button>
              <button
                onClick={() => handleDelete(confirmDelete.id)}
                disabled={deletingId === confirmDelete.id}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition text-sm font-semibold"
              >
                {deletingId === confirmDelete.id ? "Tar bort..." : "Ja, ta bort"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}