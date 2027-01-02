// Enquiries — design.md §8.

import { db } from "@/lib/db";
import { projectLabel } from "@/lib/utils";
import { requireStaff } from "@/lib/security/current-actor";
import { ENQUIRY_FOLLOW_UP_PURPOSE } from "@/lib/services/enquiry-service";
import { can } from "@/lib/security/permissions";
import { maskMobile } from "@/lib/security/identity";
import EnquiriesClient, { type EnquiryRowView } from "./enquiries-client";

export const dynamic = "force-dynamic";

export default async function EnquiriesPage({
  searchParams,
}: {
  searchParams: Promise<{ for?: string; enquiry?: string }>;
}) {
  const actor = await requireStaff();
  // A Customer profile's Start Enquiry lands here with ?for=<personId>.
  // A Dashboard follow-up task lands here with ?enquiry=<id>: that row opens.
  const { for: startFor, enquiry: focusId } = await searchParams;
  const enquiryInclude = {
    person: true,
    project: true,
    plot: true,
    sourceMember: { include: { person: true } },
    sourceCustomer: { include: { person: true } },
    assignedStaff: { include: { person: true } },
    followUps: { orderBy: { at: "desc" as const }, take: 1 },
  };

  const [enquiries, projects, plots, people, members, customers] = await Promise.all([
    db.enquiry.findMany({ include: enquiryInclude, orderBy: { createdAt: "desc" }, take: 200 }),
    db.project.findMany({ orderBy: { name: "asc" } }),
    db.plot.findMany({
      // Status and size travel with the Plot so the form can say what the
      // Enquiry is actually about, the way the Booking form does.
      select: {
        id: true,
        plotNumber: true,
        plotType: true,
        projectId: true,
        status: true,
        widthFt: true,
        lengthFt: true,
        areaSqFt: true,
        areaSqM: true,
      },
      orderBy: { plotNumber: "asc" },
    }),
    db.person.findMany({
      where: { mergeStatus: { not: "MERGED_AWAY" } },
      select: {
        id: true,
        fullName: true,
        primaryMobile: true,
        city: true,
        customerProfile: { select: { customerId: true } },
        memberProfile: { select: { memberId: true } },
      },
      orderBy: { fullName: "asc" },
    }),
    db.memberProfile.findMany({
      where: { status: "ACTIVE" },
      include: { person: true },
      orderBy: { memberId: "asc" },
    }),
    // A By Customer Enquiry names the Customer who sourced it (prd-complete §9.2).
    db.customerProfile.findMany({
      include: { person: true },
      orderBy: { customerId: "asc" },
    }),
  ]);
  // The focused Enquiry may be older than the latest 200.
  if (focusId && !enquiries.some((e) => e.id === focusId)) {
    const focused = await db.enquiry.findUnique({ where: { id: focusId }, include: enquiryInclude }).catch(() => null);
    if (focused) enquiries.unshift(focused);
  }

  const followUpDue = new Map(
    (
      await db.task.findMany({
        where: { recordKind: "Enquiry", purpose: ENQUIRY_FOLLOW_UP_PURPOSE, status: "PENDING", recordId: { in: enquiries.map((e) => e.id) } },
        select: { recordId: true, dueAt: true },
      })
    ).map((t) => [t.recordId, t.dueAt] as const)
  );

  const rows: EnquiryRowView[] = enquiries.map((e) => ({
    id: e.id,
    enquiryNo: e.enquiryNo,
    name: e.person.fullName,
    personId: e.personId,
    // Contact numbers are masked in list views by default (DESIGN §2.6).
    mobileMasked: maskMobile(e.person.primaryMobile),
    city: e.person.city ?? "—",
    project: projectLabel(e.project),
    plot: e.plot ? e.plot.plotNumber : "General",
    plotType: e.plot ? e.plot.plotType : null,
    plotRequirement: e.plotRequirement,
    source: e.source,
    // Whoever the Enquiry came through, read the way an ID column reads: the
    // reference first, the person under it. A Member and a Customer are the
    // two that carry one; the other sources are nobody in particular.
    sourceRefId: e.sourceMember?.memberId ?? e.sourceCustomer?.customerId ?? null,
    sourceRefName: e.sourceMember?.person.fullName ?? e.sourceCustomer?.person.fullName ?? null,
    sourceRefPersonId: e.sourceMember?.personId ?? e.sourceCustomer?.personId ?? null,
    sourceRefKind: e.sourceMember ? ("member" as const) : e.sourceCustomer ? ("customer" as const) : null,
    status: e.status,
    closeReason: e.closeReason,
    remark: e.remark,
    assignedTo: e.assignedStaff?.person.fullName ?? "CRM team",
    // The Staff ID is what a reassignment is filed under, and it tells two
    // people with the same name apart — the column filters on it.
    assignedStaffCode: e.assignedStaff?.staffAccountId ?? null,
    lastOutcome: e.followUps[0]?.outcome ?? null,
    // The live follow-up task holds the next date — the first one is set only
    // there, so every new Enquiry read "No follow-up yet". Booked or Closed,
    // nothing is due next.
    nextFollowUpAt:
      e.status === "ACTIVE" ? ((followUpDue.get(e.id) ?? e.followUps[0]?.nextAt)?.toISOString() ?? null) : null,
    createdAt: e.createdAt.toISOString(),
  }));

  return (
    <EnquiriesClient
      role={actor.role}
      actorName={actor.name}
      staffAccountId={actor.staffAccountId}
      rows={rows}
      projects={projects.map((p) => ({ id: p.id, name: projectLabel(p) }))}
      plots={plots.map((p) => ({
        id: p.id,
        projectId: p.projectId,
        label: p.plotNumber,
        plotType: p.plotType,
        status: p.status,
        widthFt: p.widthFt?.toString() ?? "",
        lengthFt: p.lengthFt?.toString() ?? "",
        areaSqFt: p.areaSqFt.toDecimalPlaces(2).toString(),
        areaSqM: p.areaSqM.toDecimalPlaces(2).toString(),
      }))}
      people={people.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        mobileMasked: maskMobile(p.primaryMobile),
        customerId: p.customerProfile?.customerId ?? null,
        memberId: p.memberProfile?.memberId ?? null,
      }))}
      members={members.map((m) => ({ id: m.id, label: `${m.memberId} · ${m.person.fullName}` }))}
      customers={customers.map((c) => ({ id: c.id, label: `${c.customerId} · ${c.person.fullName}` }))}
      canManage={can(actor.role, "ENQUIRY_MANAGE", actor.extraPermissions)}
      startFor={startFor && people.some((p) => p.id === startFor) ? startFor : null}
      focus={focusId && rows.some((r) => r.id === focusId) ? focusId : null}
    />
  );
}
