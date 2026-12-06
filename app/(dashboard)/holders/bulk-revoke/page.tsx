"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import { Card, CardHeader, CardBody } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import PageHeader from "@/components/ui/PageHeader";
import Select from "@/components/ui/Select";
import toast from "react-hot-toast";
import { Ban, Eye, AlertTriangle } from "lucide-react";

interface Preview {
  holders: number;
  willRevoke: number;
  notFound: number;
  sample: { qrId: string; name: string; phone: string }[];
}

export default function BulkRevokePage() {
  const queryClient = useQueryClient();
  const [eventId, setEventId] = useState("");
  const [catId, setCatId] = useState("");
  const [tier, setTier] = useState("");
  const [phonesText, setPhonesText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<{ revoked: number } | null>(null);

  const { data: events } = useQuery({
    queryKey: ["events-list"],
    queryFn: async () => (await api.get(`/events`)).data.events,
  });
  const { data: summary } = useQuery({
    queryKey: ["pass-summary", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/pass-summary`)).data,
    enabled: !!eventId,
  });

  // Numbers can be pasted in any layout: every 10-digit number found is used.
  const phones = Array.from(
    new Set(((phonesText.match(/(?:\+?91[\s-]?)?\d{10}/g) || []) as string[]).map((p: string) => p.replace(/\D/g, "").slice(-10))),
  );

  const body = (apply: boolean) => ({
    eventId,
    catId: catId || undefined,
    subCategory: tier || undefined,
    phones: phones.length ? phones : undefined,
    apply,
  });

  const reset = () => { setPreview(null); setDone(null); };

  const previewMutation = useMutation({
    mutationFn: async () => (await api.post("/holders/bulk-revoke", body(false))).data,
    onSuccess: (d: any) => { setPreview(d); setDone(null); },
    onError: (e: any) => toast.error(e.response?.data?.error || "Preview failed"),
  });
  const applyMutation = useMutation({
    mutationFn: async () => (await api.post("/holders/bulk-revoke", body(true))).data,
    onSuccess: (d: any) => {
      setDone({ revoked: d.revoked });
      setPreview(null);
      toast.success(`${d.revoked} pass(es) revoked`);
      queryClient.invalidateQueries({ queryKey: ["pass-summary"] });
      queryClient.invalidateQueries({ queryKey: ["holders"] });
    },
    onError: (e: any) => toast.error(e.response?.data?.error || "Revoke failed"),
  });

  const chosenType = summary?.types?.find((t: any) => t.catId === catId);
  const canPreview = !!eventId && (!!catId || phones.length > 0) && !previewMutation.isPending;

  return (
    <div className="max-w-3xl mx-auto space-y-4 sm:space-y-6">
      <PageHeader
        title="Bulk Revoke"
        subtitle="Make many QR passes invalid at once. They also disappear from people's app."
        backHref="/holders"
      />

      <Card className="p-0 sm:p-6">
        <CardHeader>
          <h2 className="font-semibold flex items-center"><Ban className="w-5 h-5 mr-2" />1 · Which passes</h2>
        </CardHeader>
        <CardBody className="space-y-4">
          <Select
            label="Event"
            value={eventId}
            onChange={(e) => { setEventId(e.target.value); setCatId(""); reset(); }}
            options={[{ value: "", label: "Select an event" }, ...(events || []).map((e: any) => ({ value: e._id, label: `${e.name} (${e.eventCode})` }))]}
          />
          {eventId && (
            <Select
              label="Pass type"
              value={catId}
              onChange={(e) => { setCatId(e.target.value); reset(); }}
              options={[
                { value: "", label: "Any type (use phone numbers below)" },
                ...(summary?.types || []).map((t: any) => ({ value: t.catId, label: `${t.name} — ${t.active} active` })),
              ]}
            />
          )}
          {catId && (
            <Select
              label="Category (optional)"
              value={tier}
              onChange={(e) => { setTier(e.target.value); reset(); }}
              options={[{ value: "", label: "All categories" }, { value: "A", label: "A" }, { value: "B", label: "B" }, { value: "C", label: "C" }]}
            />
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Only these phone numbers (optional if you chose a pass type)
            </label>
            <textarea
              value={phonesText}
              onChange={(e) => { setPhonesText(e.target.value); reset(); }}
              rows={5}
              placeholder={"9000000001\n9000000002"}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none font-mono text-base sm:text-sm resize-y"
            />
            {phones.length > 0 && <p className="text-xs text-gray-500 mt-1">{phones.length} number(s) found</p>}
          </div>
          <Button onClick={() => previewMutation.mutate()} disabled={!canPreview} loading={previewMutation.isPending}>
            <Eye className="w-4 h-4 mr-2" />Preview
          </Button>
          {!catId && phones.length === 0 && eventId && (
            <p className="text-xs text-gray-500">Choose a pass type or paste phone numbers. Everything is never revoked by accident.</p>
          )}
        </CardBody>
      </Card>

      {preview && (
        <Card className="p-0 sm:p-6 border-amber-300">
          <CardHeader>
            <h2 className="font-semibold flex items-center text-amber-800"><AlertTriangle className="w-5 h-5 mr-2" />2 · Check, then revoke</h2>
          </CardHeader>
          <CardBody className="space-y-3">
            <p className="text-sm text-gray-800">
              <b>{preview.willRevoke}</b> active pass(es) will be revoked{chosenType ? ` (${chosenType.name}${tier ? ` ${tier}` : ""})` : ""}.
              {preview.notFound > 0 && <> {preview.notFound} number(s) you pasted have no pass in this event.</>}
            </p>
            {preview.sample.length > 0 && (
              <ul className="text-sm text-gray-600 divide-y divide-gray-100 border rounded-lg">
                {preview.sample.map((s) => (
                  <li key={s.qrId} className="px-3 py-2 flex justify-between"><span>{s.name}</span><span className="font-mono">{s.phone}</span></li>
                ))}
                {preview.willRevoke > preview.sample.length && (
                  <li className="px-3 py-2 text-gray-500">…and {preview.willRevoke - preview.sample.length} more</li>
                )}
              </ul>
            )}
            <p className="text-xs text-red-600">A revoked pass cannot be switched back on. To give the person a pass again, issue a new one.</p>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              disabled={preview.willRevoke === 0 || applyMutation.isPending}
              loading={applyMutation.isPending}
              onClick={() => {
                if (confirm(`Revoke ${preview.willRevoke} pass(es)? This cannot be undone.`)) applyMutation.mutate();
              }}
            >
              <Ban className="w-4 h-4 mr-2" />Revoke {preview.willRevoke} pass(es)
            </Button>
          </CardBody>
        </Card>
      )}

      {done && (
        <Card className="p-4 border-green-300 bg-green-50 text-green-800 text-sm">
          Done: {done.revoked} pass(es) revoked. They are being removed from people's app now; this can take a few minutes for a big batch.
        </Card>
      )}
    </div>
  );
}
