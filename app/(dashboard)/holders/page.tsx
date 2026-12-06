"use client";

import api from "@/lib/api";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import Link from "next/link";
import { format } from "date-fns";
import { formatIST } from "@/lib/dateUtils";
import {
  Plus,
  Search,
  Upload,
  Download,
  QrCode,
  Phone,
  Mail,
  MoreVertical,
  RefreshCw,
  Tags,
  Pencil,
  Ban,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import PageHeader from "@/components/ui/PageHeader";
import toast from "react-hot-toast";


// Pass type + A/B/C category chips (shared by the phone cards and the table).
function CategoryBadges({ holder }: { holder: any }) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className="px-2 py-1 text-xs rounded-full"
        style={{
          backgroundColor: holder.catId?.color + "20",
          color: holder.catId?.color,
        }}
      >
        {holder.catId?.name || holder.holderType}
      </span>
      {holder.subCategory && (
        <span className={`px-1.5 py-0.5 text-[10px] font-black font-mono rounded border ${
          holder.subCategory === "A" ? "bg-amber-100 text-amber-800 border-amber-300" :
          holder.subCategory === "B" ? "bg-slate-100 text-slate-700 border-slate-300" :
          holder.subCategory === "C" ? "bg-orange-100 text-orange-800 border-orange-300" :
          "bg-purple-100 text-purple-800 border-purple-300"
        }`}>{holder.subCategory}</span>
      )}
    </div>
  );
}

function StatusBadge({ holder }: { holder: any }) {
  return (
    <span
      className={`px-2 py-1 text-xs rounded-full whitespace-nowrap ${
        holder.qrPass?.status === "active"
          ? "bg-green-100 text-green-700"
          : holder.qrPass?.status === "revoked"
            ? "bg-red-100 text-red-700"
            : "bg-gray-100 text-gray-700"
      }`}
    >
      {holder.qrPass?.status || "pending"}
    </span>
  );
}

export default function HoldersPage() {
  const [search, setSearch] = useState("");
  const [selectedEvent, setSelectedEvent] = useState("");
  const [filterType, setFilterType] = useState("");
  const [page, setPage] = useState(1);
  const [resendingAll, setResendingAll] = useState(false);
  const [categoryHolder, setCategoryHolder] = useState<any | null>(null);
  const [categoryDraft, setCategoryDraft] = useState("");
  const queryClient = useQueryClient();

  const { data: events } = useQuery({
    queryKey: ["events-list"],
    queryFn: async () => {
      const response = await api.get(`/events`);
      return response.data.events;
    },
  });

  const selectedEventData = events?.find((e: any) => e._id === selectedEvent);

  const { data: holderTypes } = useQuery({
    queryKey: ["holder-types-filter", selectedEvent],
    queryFn: async () => {
      if (!selectedEvent) return [];
      const response = await api.get(`/events/${selectedEvent}/holder-types`);
      return response.data;
    },
    enabled: !!selectedEvent,
  });

  // How many passes of each type this event has (active / revoked), shown as chips above the list.
  const { data: passSummary } = useQuery({
    queryKey: ["pass-summary", selectedEvent],
    queryFn: async () => (await api.get(`/events/${selectedEvent}/pass-summary`)).data,
    enabled: !!selectedEvent,
  });

  const { data: holdersData, isLoading } = useQuery({
    queryKey: ["holders", selectedEvent, search, filterType, page],
    queryFn: async () => {
      if (!selectedEvent) return null;
      const params = new URLSearchParams();
      if (search) params.append("search", search);
      if (filterType) params.append("catId", filterType);
      params.append("page", page.toString());
      params.append("limit", "20");
      const response = await api.get(
        `/events/${selectedEvent}/holders?${params}`,
      );
      return response.data;
    },
    enabled: !!selectedEvent,
  });

  const handleExport = async () => {
    if (!selectedEvent) {
      toast.error("Please select an event first");
      return;
    }
    try {
      const response = await api.get(
        `/events/${selectedEvent}/holders/export`,
        {
          responseType: "blob",
        },
      );
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `holders-${selectedEvent}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success("Export started");
    } catch (error) {
      toast.error("Export failed");
    }
  };

  const handleResendQR = async (qrId: string) => {
    try {
      await api.post(`/qr/${qrId}/resend`, {
        deliveryMethod: "whatsapp",
      });
      toast.success("QR resent successfully");
    } catch (error) {
      toast.error("Failed to resend QR");
    }
  };

  // "Resend All" — resends WhatsApp only for this event's still-pending/failed
  // active passes; the backend never touches anything already sent/delivered,
  // so this is safe to click again later without spamming everyone twice.
  const handleResendAll = async () => {
    if (!selectedEvent) {
      toast.error("Please select an event first");
      return;
    }
    if (
      !confirm(
        `Resend WhatsApp to every pending/failed pass in "${selectedEventData?.name || "this event"}"? Passes already sent or delivered will NOT be touched.`,
      )
    )
      return;

    setResendingAll(true);
    try {
      const response = await api.post(
        `/events/${selectedEvent}/holders/resend-whatsapp`,
      );
      const { started, targetCount, message } = response.data;
      if (started) {
        toast.success(message || `Resending to ${targetCount} pass(es)...`);
        // Sends happen in the background on the server (can take a while for
        // a large batch) — nudge the list to refetch a few times so statuses
        // update without the admin having to manually refresh.
        [4000, 12000, 30000, 60000].forEach((delay) => {
          setTimeout(() => {
            queryClient.invalidateQueries({ queryKey: ["holders"] });
          }, delay);
        });
      } else {
        toast.success(message || "Nothing to resend — everyone already has their pass.");
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to start resend");
    } finally {
      setResendingAll(false);
    }
  };

  const handleRevokeQR = async (qrId: string) => {
    if (!confirm("Are you sure you want to revoke this QR pass?")) return;
    try {
      await api.patch(`/qr/${qrId}/revoke`);
      toast.success("QR revoked successfully");
      queryClient.invalidateQueries({ queryKey: ["holders"] });
      queryClient.invalidateQueries({ queryKey: ["pass-summary"] });
    } catch (error) {
      toast.error("Failed to revoke QR");
    }
  };

  const handleCategoryEdit = async () => {
    if (!categoryHolder) return;
    try {
      await api.patch(`/holders/${categoryHolder._id}`, {
        subCategory: categoryDraft,
      });
      toast.success(
        "Category updated — shows new category on next scan",
      );
      setCategoryHolder(null);
      queryClient.invalidateQueries({ queryKey: ["holders"] });
      queryClient.invalidateQueries({ queryKey: ["holder", categoryHolder._id] });
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to update category");
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <PageHeader
        title="Holders"
        subtitle="Manage QR pass holders"
        actions={
          <>
            <Link href="/holders/import">
              <Button variant="outline" className="w-full">
                <Upload className="w-5 h-5 mr-2" />
                Bulk Import
              </Button>
            </Link>
            <Link href="/holders/bulk-revoke">
              <Button variant="outline" className="w-full">
                <Ban className="w-5 h-5 mr-2" />
                Bulk Revoke
              </Button>
            </Link>
            <Link href="/holders/bulk-update-category">
              <Button variant="outline" className="w-full">
                <Tags className="w-5 h-5 mr-2" />
                Update Category
              </Button>
            </Link>
            <Link href="/holders/create" className="basis-full sm:basis-auto">
              <Button className="w-full">
                <Plus className="w-5 h-5 mr-2" />
                Issue QR Pass
              </Button>
            </Link>
          </>
        }
      />

      {/* Event Selection */}
      <Card>
        <div className="flex flex-col lg:flex-row gap-3 lg:gap-4">
          <select
            value={selectedEvent}
            onChange={(e) => {
              setSelectedEvent(e.target.value);
              setFilterType("");
              setPage(1);
            }}
            className="w-full lg:w-auto lg:flex-1 min-w-0 px-4 py-2.5 sm:py-2 text-base sm:text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500"
          >
            <option value="">Select an event...</option>
            {events?.map((event: any) => (
              <option key={event._id} value={event._id}>
                {event.name} ({event.eventCode})
              </option>
            ))}
          </select>

          {selectedEvent && holderTypes && holderTypes.length > 0 && (
            <select
              value={filterType}
              onChange={(e) => { setFilterType(e.target.value); setPage(1); }}
              className="w-full lg:w-auto px-4 py-2.5 sm:py-2 text-base sm:text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500"
            >
              <option value="">All Types</option>
              {holderTypes.map((ht: any) => (
                <option key={ht._id} value={ht._id}>
                  {ht.icon || "👤"} {ht.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex-1 min-w-0">
            <Input
              placeholder="Search by name, phone, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              icon={<Search className="w-5 h-5" />}
            />
          </div>

          <div className="flex gap-2 lg:gap-4 [&>*]:flex-1 lg:[&>*]:flex-none">
            <Button variant="outline" onClick={handleExport}>
              <Download className="w-5 h-5 mr-2" />
              Export
            </Button>

            {selectedEvent && (
              <Button
                variant="outline"
                onClick={handleResendAll}
                disabled={resendingAll}
                title="Resend WhatsApp to every pending/failed pass in this event"
              >
                <RefreshCw className={`w-5 h-5 mr-2 ${resendingAll ? "animate-spin" : ""}`} />
                Resend All
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Passes issued, by type */}
      {selectedEvent && passSummary?.types?.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => { setFilterType(""); setPage(1); }}
            className={`px-3 py-2 rounded-lg border text-sm text-left ${!filterType ? "border-orange-500 bg-orange-50" : "border-gray-200 bg-white"}`}
          >
            <div className="font-semibold text-gray-900">All passes</div>
            <div className="text-xs text-gray-500">{passSummary.totals.active} active · {passSummary.totals.revoked} revoked</div>
          </button>
          {passSummary.types.map((t: any) => (
            <button
              key={t.catId}
              onClick={() => { setFilterType(t.catId); setPage(1); }}
              className={`px-3 py-2 rounded-lg border text-sm text-left ${filterType === t.catId ? "border-orange-500 bg-orange-50" : "border-gray-200 bg-white"}`}
            >
              <div className="font-semibold text-gray-900">{t.icon || ""} {t.name}</div>
              <div className="text-xs text-gray-500">{t.active} active{t.revoked ? ` · ${t.revoked} revoked` : ""}</div>
            </button>
          ))}
        </div>
      )}

      {/* Holders Table */}
      {!selectedEvent ? (
        <Card>
          <div className="text-center py-12 text-gray-500">
            Please select an event to view holders
          </div>
        </Card>
      ) : isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : (
        <Card padding={false}>
          {/* Phones: one card per holder */}
          <ul className="md:hidden divide-y divide-gray-100">
            {holdersData?.holders?.map((holder: any) => (
              <li key={holder._id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/holders/${holder._id}`} className="min-w-0 flex-1">
                    <div className="font-semibold text-gray-900 truncate">
                      {holder.name}
                    </div>
                    <div className="text-sm text-gray-500 flex items-center mt-0.5">
                      <Phone className="w-3 h-3 mr-1 flex-shrink-0" />
                      {holder.phone}
                    </div>
                    {holder.email && (
                      <div className="text-sm text-gray-500 flex items-center min-w-0">
                        <Mail className="w-3 h-3 mr-1 flex-shrink-0" />
                        <span className="truncate">{holder.email}</span>
                      </div>
                    )}
                  </Link>
                  <div className="flex flex-col items-end gap-1 flex-shrink-0">
                    <StatusBadge holder={holder} />
                    {holder.qrPass?.redemptionCount > 0 && (
                      <div className="text-xs text-gray-500">
                        Scanned: {holder.qrPass.redemptionCount}x
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-gray-500">
                  <CategoryBadges holder={holder} />
                  <code className="bg-gray-100 px-2 py-1 rounded break-all">
                    {holder.qrPass?.qrId || "Not generated"}
                  </code>
                  <span>{formatIST(holder.issuedAt, "MMM d, yyyy")}</span>
                </div>
                {holder.passCount > 1 && (
                  <div className="text-xs text-orange-600 mt-1">
                    {holder.passCount} passes
                    {holder.qrPass?.windowed && holder.qrPass?.validFrom && (
                      <span className="text-gray-500"> · showing {formatIST(holder.qrPass.validFrom, "d MMM")}</span>
                    )}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:min-h-[40px] [&>*]:inline-flex [&>*]:items-center [&>*]:justify-center [&>*]:rounded-lg [&>*]:border [&>*]:px-3 [&>*]:text-sm [&>*]:font-medium">
                  <Link
                    href={`/holders/${holder._id}`}
                    className="border-blue-200 text-blue-700 bg-blue-50 active:bg-blue-100"
                  >
                    View
                  </Link>
                  {holder.qrPass?.status !== "revoked" && (
                    <button
                      onClick={() => {
                        setCategoryDraft(holder.subCategory || "");
                        setCategoryHolder(holder);
                      }}
                      className="border-orange-200 text-orange-700 bg-orange-50 active:bg-orange-100"
                    >
                      Category
                    </button>
                  )}
                  {/* Several passes: per-pass actions live on the holder page */}
                  {holder.qrPass?.status === "active" && !(holder.passCount > 1) && (
                    <>
                      <button
                        onClick={() => handleResendQR(holder.qrPass.qrId)}
                        className="border-green-200 text-green-700 bg-green-50 active:bg-green-100"
                      >
                        Resend
                      </button>
                      <button
                        onClick={() => handleRevokeQR(holder.qrPass.qrId)}
                        className="border-red-200 text-red-700 bg-red-50 active:bg-red-100"
                      >
                        Revoke
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop / tablet: table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Holder
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Type / Category
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    QR ID
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Issued
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {holdersData?.holders?.map((holder: any) => (
                  <tr key={holder._id} className="hover:bg-gray-50">
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="font-medium text-gray-900">
                        {holder.name}
                      </div>
                      <div className="text-sm text-gray-500 flex items-center mt-1">
                        <Phone className="w-3 h-3 mr-1" />
                        {holder.phone}
                      </div>
                      {holder.email && (
                        <div className="text-sm text-gray-500 flex items-center">
                          <Mail className="w-3 h-3 mr-1" />
                          {holder.email}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <CategoryBadges holder={holder} />
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <code className="text-xs bg-gray-100 px-2 py-1 rounded">
                        {holder.qrPass?.qrId || "Not generated"}
                      </code>
                      {holder.passCount > 1 && (
                        <div className="text-xs text-orange-600 mt-1">
                          {holder.passCount} passes
                          {holder.qrPass?.windowed && holder.qrPass?.validFrom && (
                            <span className="text-gray-500"> · showing {formatIST(holder.qrPass.validFrom, "d MMM")}</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <StatusBadge holder={holder} />
                      {holder.qrPass?.redemptionCount > 0 && (
                        <div className="text-xs text-gray-500 mt-1">
                          Scanned: {holder.qrPass.redemptionCount}x
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-500">
                      {formatIST(holder.issuedAt, "MMM d, yyyy")}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                        <Link
                          href={`/holders/${holder._id}`}
                          className="text-blue-600 hover:text-blue-800"
                        >
                          View
                        </Link>
                        {holder.qrPass?.status !== "revoked" && (
                          <button
                            onClick={() => {
                              setCategoryDraft(holder.subCategory || "");
                              setCategoryHolder(holder);
                            }}
                            className="text-orange-600 hover:text-orange-800"
                          >
                            Category
                          </button>
                        )}
                        {/* Several passes: per-pass actions live on the holder page */}
                        {holder.qrPass?.status === "active" && !(holder.passCount > 1) && (
                          <>
                            <button
                              onClick={() => handleResendQR(holder.qrPass.qrId)}
                              className="text-green-600 hover:text-green-800"
                            >
                              Resend
                            </button>
                            <button
                              onClick={() => handleRevokeQR(holder.qrPass.qrId)}
                              className="text-red-600 hover:text-red-800"
                            >
                              Revoke
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {holdersData?.pagination && holdersData.pagination.pages > 1 && (
            <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-sm text-gray-500 text-center sm:text-left">
                Showing {(page - 1) * 20 + 1} to{" "}
                {Math.min(page * 20, holdersData.pagination.total)} of{" "}
                {holdersData.pagination.total} holders
              </div>
              <div className="flex gap-2 w-full sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === holdersData.pagination.pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Single category edit for one holder */}
      <Modal
        isOpen={!!categoryHolder}
        onClose={() => setCategoryHolder(null)}
        title="Change Category"
        onConfirm={handleCategoryEdit}
        size="md"
        confirmText="Save"
      >
        {categoryHolder && (
          <>
            <p className="text-sm text-gray-600 mb-3">
              Pick the new category for{" "}
              <span className="font-semibold text-gray-900">
                {categoryHolder.name}
              </span>{" "}
              <span className="text-gray-400">({categoryHolder.phone})</span>.
            </p>
            <div className="flex gap-2">
              {["A", "B", "C"].map((t) => (
                <button
                  key={t}
                  onClick={() => setCategoryDraft(t)}
                  className={`flex-1 px-4 py-3 rounded-xl border-2 font-mono font-black text-lg transition-colors ${
                    categoryDraft === t
                      ? "border-orange-600 bg-orange-50 text-orange-700"
                      : "border-gray-200 bg-white text-gray-600 hover:border-orange-300"
                  }`}
                >
                  {t}
                </button>
              ))}
              <button
                onClick={() => setCategoryDraft("")}
                className={`px-3 py-3 rounded-xl border-2 text-sm font-medium transition-colors ${
                  categoryDraft === ""
                    ? "border-slate-400 bg-slate-100 text-slate-700"
                    : "border-gray-200 bg-white text-gray-600 hover:border-slate-300"
                }`}
              >
                None
              </button>
            </div>
            <p className="mt-4 text-xs text-gray-500 leading-relaxed">
              Takes effect immediately — the issued pass stays the same and will
              show the new category on the next scan. No re-issue needed.
            </p>
          </>
        )}
      </Modal>
    </div>
  );
}
