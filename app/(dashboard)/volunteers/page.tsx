"use client";

import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api"; // FIX: use authenticated instance
import toast from "react-hot-toast";
import { Plus, Search, Edit, Trash2, Key, Shield } from "lucide-react";
import { Card, CardHeader, CardBody } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import PageHeader from "@/components/ui/PageHeader";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";


export default function VolunteersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingVolunteer, setEditingVolunteer] = useState<any>(null);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    assignedEvents: [] as string[],
    assignedEntryPoints: [] as string[],
    assignedVenues: [] as number[],
    autoAssignNewEvents: false,
  });

  // Fetch volunteers
  const { data: volunteersData, isLoading } = useQuery({
    queryKey: ["volunteers", search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search) params.append("search", search);
      const response = await api.get(`/volunteers?${params}`);
      return response.data.volunteers;
    },
  });

  // Fetch events for assignment
  const { data: events } = useQuery({
    queryKey: ["events-active"],
    queryFn: async () => {
      const response = await api.get(`/events`);
      return response.data.events;
    },
  });

  // Fetch available entry points — keyed on selected events so it refetches when they change
  const { data: availableEntryPoints } = useQuery({
    queryKey: ["available-entry-points", ...formData.assignedEvents],
    queryFn: async () => {
      // FIX BUG 2: was static key ["available-entry-points"] — cached result was reused
      // even after admin checked new events, so new event stations never appeared.
      const params = formData.assignedEvents.length > 0
        ? "?" + formData.assignedEvents.map(id => `eventId=${id}`).join("&")
        : "";
      const response = await api.get(`/volunteers/available-entry-points${params}`);
      return response.data.entryPoints;
    },
    enabled: true,
  });

  // Create volunteer mutation
  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await api.post(`/volunteers`, data);
      return response.data;
    },
    onSuccess: () => {
      toast.success("Volunteer created successfully");
      setShowModal(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ["volunteers"] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to create volunteer");
    },
  });

  // Update volunteer mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const response = await api.put(`/volunteers/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      toast.success("Volunteer updated successfully");
      setShowModal(false);
      setEditingVolunteer(null);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ["volunteers"] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to update volunteer");
    },
  });

  // Delete volunteer mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/volunteers/${id}`);
    },
    onSuccess: () => {
      toast.success("Volunteer deleted");
      queryClient.invalidateQueries({ queryKey: ["volunteers"] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.error || "Failed to delete volunteer");
    },
  });

  const resetForm = () => {
    setFormData({
      name: "",
      email: "",
      phone: "",
      password: "",
      assignedEvents: [],
      assignedEntryPoints: [],
      assignedVenues: [],
      autoAssignNewEvents: false,
    });
  };

  const handleEdit = (volunteer: any) => {
    setEditingVolunteer(volunteer);
    const assignedEventIds = volunteer.assignedEvents?.map((e: any) => e._id || e) || [];
    // Only pre-check entry points that belong to the volunteer's assigned events.
    // assignedEntryPoints from the list view is already cleaned by the backend
    // (orphaned/duplicate IDs removed), so we can use it directly.
    const assignedEpIds = (volunteer.assignedEntryPoints || []).map((e: any) => e._id || e);
    setFormData({
      name: volunteer.name,
      email: volunteer.email || "",
      phone: volunteer.phone || "",
      password: "",
      assignedEvents: assignedEventIds,
      assignedEntryPoints: assignedEpIds,
      assignedVenues: volunteer.assignedVenues || [],
      autoAssignNewEvents: !!volunteer.autoAssignNewEvents,
    });
    setShowModal(true);
  };

  // FIXED: Made e optional and check before calling preventDefault
  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    // Send only the entry points currently checked in the form.
    // The backend validates every ID against the assigned events and purges
    // any orphaned/stale IDs — so we never accidentally re-add deleted ones.
    const allEntryPointIds = Array.from(new Set([...formData.assignedEntryPoints]));

    const data = {
      ...formData,
      assignedEventIds: formData.assignedEvents,
      assignedEntryPointIds: allEntryPointIds,
    };

    if (editingVolunteer) {
      updateMutation.mutate({ id: editingVolunteer._id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  // ─── FIX: auto-select/deselect stations when toggling events ─────────────
  // Track which event was just added so the effect below can auto-select
  // its stations once the entry-point query refetches.
  const justAddedEventRef = useRef<string | null>(null);

  const toggleEvent = (eventId: string) => {
    const removing = formData.assignedEvents.includes(eventId);

    setFormData((prev) => ({
      ...prev,
      assignedEvents: removing
        ? prev.assignedEvents.filter((id) => id !== eventId)
        : [...prev.assignedEvents, eventId],
      // When REMOVING an event, also drop its entry points so the
      // backend doesn't silently keep old stations the volunteer can no
      // longer use.
      assignedEntryPoints: removing
        ? prev.assignedEntryPoints.filter((epId) => {
            const ep = availableEntryPoints?.find((e: any) => e._id === epId);
            return ep && (ep.eventId?._id || ep.eventId) !== eventId;
          })
        : prev.assignedEntryPoints,
    }));

    // Track which event was just added so the effect below can auto-select
    // its stations once the entry-point query refetches.
    if (!removing) {
      justAddedEventRef.current = eventId;
    }
  };

  // When a new event is toggled on and the available entry points
  // refetch, auto-select all stations belonging to that event so the
  // volunteer actually has scanners for the new event.
  useEffect(() => {
    const eventId = justAddedEventRef.current;
    if (!eventId || !availableEntryPoints) return;
    justAddedEventRef.current = null;

    const stationsForEvent = availableEntryPoints
      .filter((ep: any) => (ep.eventId?._id || ep.eventId) === eventId)
      .map((ep: any) => ep._id);

    if (stationsForEvent.length === 0) return;

    setFormData((prev) => ({
      ...prev,
      assignedEntryPoints: Array.from(
        new Set([...prev.assignedEntryPoints, ...stationsForEvent])
      ),
    }));
  }, [availableEntryPoints]);
  // ─────────────────────────────────────────────────────────────────────────

  const toggleVenue = (venueKey: string) => {
    setFormData((prev) => {
      const current = prev.assignedVenues || [];
      const key = parseInt(venueKey);
      return {
        ...prev,
        assignedVenues: current.includes(key)
          ? current.filter((v) => v !== key)
          : [...current, key],
      };
    });
  };

  // Get venues for selected events
  const selectedEventsVenues =
    events
      ?.filter((e: any) => formData.assignedEvents.includes(e._id))
      ?.flatMap((e: any) =>
        (Array.isArray(e.venue) ? e.venue : []).map((v: any, i: number) => ({
          ...v,
          eventName: e.name,
          eventCode: e.eventCode,
          venueIndex: i,
        })),
      ) || [];

  const toggleEntryPoint = (epId: string) => {
    setFormData((prev) => ({
      ...prev,
      assignedEntryPoints: prev.assignedEntryPoints.includes(epId)
        ? prev.assignedEntryPoints.filter((id) => id !== epId)
        : [...prev.assignedEntryPoints, epId],
    }));
  };

  // FIX BUG 3: show entry points for ALL assigned events (not just those currently
  // visible/checked). Previously, entry points from an already-assigned event that
  // was not re-checked during edit were hidden AND dropped from the save payload —
  // silently removing the volunteer's existing assignments on every edit.
  const filteredEntryPoints = availableEntryPoints?.filter(
    (ep: any) =>
      formData.assignedEvents.length === 0 ||
      formData.assignedEvents.includes(ep.eventId?._id || ep.eventId),
  );

  const renderVenueChips = (volunteer: any) =>
    volunteer.assignedVenues?.map((vIndex: number) => {
      // Look up venue from this volunteer's own assigned events
      const volunteerVenues = (volunteer.assignedEvents || [])
        .flatMap((ev: any) =>
          (Array.isArray(ev.venue) ? ev.venue : []).map((v: any, i: number) => ({
            ...v, eventCode: ev.eventCode, venueIndex: i,
          }))
        );
      const eventVenue = volunteerVenues.find((v: any) => v.venueIndex === vIndex);
      return eventVenue ? (
        <span
          key={vIndex}
          className="px-2 py-1 text-xs bg-purple-100 text-purple-700 rounded-full"
        >
          {eventVenue.eventCode}: {eventVenue.name}
        </span>
      ) : null;
    });

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <PageHeader
        title="Volunteers"
        subtitle="Manage scanning volunteers"
        actions={
          <Button
            onClick={() => {
              setShowModal(true);
              setEditingVolunteer(null);
              resetForm();
            }}
          >
            <Plus className="w-5 h-5 mr-2" />
            Add Volunteer
          </Button>
        }
      />

      {/* Search */}
      <Card padding={false}>
        <CardBody>
          <Input
            placeholder="Search volunteers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search className="w-5 h-5" />}
          />
        </CardBody>
      </Card>

      {/* Volunteers List */}
      <Card padding={false}>
        {/* Phones: one card per volunteer */}
        <ul className="md:hidden divide-y divide-gray-100">
          {volunteersData?.map((volunteer: any) => (
            <li key={volunteer._id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 break-words">{volunteer.name}</p>
                  <p className="text-sm text-gray-500 break-all">
                    {volunteer.email || volunteer.phone || "N/A"}
                  </p>
                </div>
                <span
                  className={`flex-shrink-0 px-2 py-1 text-xs rounded-full ${
                    volunteer.isActive
                      ? "bg-green-100 text-green-700"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  {volunteer.isActive ? "Active" : "Inactive"}
                </span>
              </div>
              {(volunteer.assignedEvents?.length > 0 ||
                volunteer.assignedEntryPoints?.length > 0 ||
                volunteer.assignedVenues?.length > 0) && (
                <div className="flex flex-wrap gap-1">
                  {volunteer.assignedEvents?.map((event: any) => (
                    <span
                      key={event._id}
                      className="px-2 py-1 text-xs bg-blue-100 text-blue-700 rounded-full"
                    >
                      {event.eventCode}
                    </span>
                  ))}
                  {volunteer.assignedEntryPoints?.map((ep: any) => (
                    <span
                      key={ep._id}
                      className="px-2 py-1 text-xs bg-orange-100 text-orange-700 rounded-full"
                    >
                      {ep.stationLabel || ep.name}
                    </span>
                  ))}
                  {renderVenueChips(volunteer)}
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => handleEdit(volunteer)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-gray-200 text-sm font-medium text-blue-700 hover:bg-blue-50"
                >
                  <Edit className="w-4 h-4" /> Edit
                </button>
                <button
                  onClick={() => deleteMutation.mutate(volunteer._id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-gray-200 text-sm font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4" /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Volunteer
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Contact
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Assigned Stations
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Venues
                </th>

                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Events
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Status
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {volunteersData?.map((volunteer: any) => (
                <tr key={volunteer._id} className="hover:bg-gray-50">
                  <td className="px-6 py-4">
                    <div className="font-medium text-gray-900">
                      {volunteer.name}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-sm text-gray-500">
                      {volunteer.email || volunteer.phone || "N/A"}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1">
                      {volunteer.assignedEntryPoints?.map((ep: any) => (
                        <span
                          key={ep._id}
                          className="px-2 py-1 text-xs bg-orange-100 text-orange-700 rounded-full"
                        >
                          {ep.stationLabel || ep.name}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1">
                      {renderVenueChips(volunteer)}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1">
                      {volunteer.assignedEvents?.map((event: any) => (
                        <span
                          key={event._id}
                          className="px-2 py-1 text-xs bg-blue-100 text-blue-700 rounded-full"
                        >
                          {event.eventCode}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`px-2 py-1 text-xs rounded-full ${
                        volunteer.isActive
                          ? "bg-green-100 text-green-700"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {volunteer.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button
                      onClick={() => handleEdit(volunteer)}
                      className="text-blue-600 hover:text-blue-800 mr-3"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => deleteMutation.mutate(volunteer._id)}
                      className="text-red-600 hover:text-red-800"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add/Edit Modal */}
      <Modal
        isOpen={showModal}
        onClose={() => {
          setShowModal(false);
          setEditingVolunteer(null);
          resetForm();
        }}
        title={editingVolunteer ? "Edit Volunteer" : "Add Volunteer"}
        size="lg"
        onConfirm={() => handleSubmit()} // FIXED: Remove the undefined as any
        confirmText={editingVolunteer ? "Update Volunteer" : "Create Volunteer"}
        loading={createMutation.isPending || updateMutation.isPending}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Form fields remain the same */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Name *"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
              required
            />
            <Input
              label="Phone"
              value={formData.phone}
              onChange={(e) =>
                setFormData({ ...formData, phone: e.target.value })
              }
              placeholder="For phone login"
            />
          </div>

          <Input
            label="Email"
            type="email"
            value={formData.email}
            onChange={(e) =>
              setFormData({ ...formData, email: e.target.value })
            }
            placeholder="For email login"
          />

          <Input
            label={
              editingVolunteer
                ? "New Password (leave blank to keep)"
                : "Password *"
            }
            type="password"
            value={formData.password}
            onChange={(e) =>
              setFormData({ ...formData, password: e.target.value })
            }
            required={!editingVolunteer}
            // "new-password" (not "current-password") stops the browser from
            // autofilling the admin's own saved password here and silently
            // changing the volunteer's login.
            autoComplete="new-password"
          />

          {/* Standing volunteer: joins every new event by itself */}
          <label className="flex items-start gap-2 p-2.5 border rounded-lg cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              className="mt-1"
              checked={formData.autoAssignNewEvents}
              onChange={(e) =>
                setFormData({ ...formData, autoAssignNewEvents: e.target.checked })
              }
            />
            <span className="text-sm text-gray-700">
              <span className="font-medium">Add to every new event automatically</span>
              <span className="block text-xs text-gray-500">
                Each new event (Day 2, Day 3, ...) is assigned to this volunteer at the same
                kind of counter they work at now. No need to update them by hand.
              </span>
            </span>
          </label>

          {/* Assign Events */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Assign Events
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 sm:max-h-32 overflow-y-auto">
              {events?.map((event: any) => (
                <label
                  key={event._id}
                  className="flex items-center p-2.5 sm:p-2 border rounded-lg cursor-pointer hover:bg-gray-50"
                >
                  <input
                    type="checkbox"
                    checked={formData.assignedEvents.includes(event._id)}
                    onChange={() => toggleEvent(event._id)}
                    className="rounded border-gray-300 text-orange-600"
                  />
                  <span className="ml-2 text-sm">
                    {event.name} ({event.eventCode})
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Assign Entry Points */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Assign Entry Points (Scanning Stations)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 sm:max-h-48 overflow-y-auto">
              {filteredEntryPoints?.map((ep: any) => (
                <label
                  key={ep._id}
                  className="flex items-center p-2.5 sm:p-2 border rounded-lg cursor-pointer hover:bg-gray-50"
                >
                  <input
                    type="checkbox"
                    checked={formData.assignedEntryPoints.includes(ep._id)}
                    onChange={() => toggleEntryPoint(ep._id)}
                    className="rounded border-gray-300 text-orange-600"
                  />
                  <span className="ml-2 text-sm">
                    {ep.stationLabel || ep.name}
                    <span className="text-xs text-gray-500 block">
                      {ep.eventId?.eventCode || ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          {/* Assign Venues */}
          {selectedEventsVenues.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Assign Venues
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 sm:max-h-32 overflow-y-auto border border-gray-200 rounded-lg p-2 sm:p-3">
                {selectedEventsVenues.map((venue: any) => {
                  const venueKey = venue.venueIndex.toString();
                  return (
                    <label
                      key={`${venue.eventCode}-${venueKey}`}
                      className={`flex items-center p-2 border rounded-lg cursor-pointer hover:bg-gray-50 ${
                        (formData.assignedVenues || []).includes(
                          venue.venueIndex,
                        )
                          ? "border-orange-500 bg-orange-50"
                          : "border-gray-200"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={(formData.assignedVenues || []).includes(
                          venue.venueIndex,
                        )}
                        onChange={() => toggleVenue(venueKey)}
                        className="rounded border-gray-300 text-orange-600 mr-2"
                      />
                      <span className="text-sm">
                        {venue.name || `Venue ${venue.venueIndex + 1}`}
                        <span className="text-xs text-gray-500 block">
                          {venue.eventCode} - {venue.address || ""}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
