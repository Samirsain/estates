-- Database controls Prisma's schema language cannot express.
-- Run after every `prisma db push`:  npm run db:constraints

-- PRD §3.1 — exactly one active MD account exists in normal operation.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_md"
  ON "StaffAccount" ("role")
  WHERE "role" = 'MD' AND "status" = 'ACTIVE';

-- PRD §14.2 — PAN Not Available requires the PAN Number to be empty.
ALTER TABLE "Person" DROP CONSTRAINT IF EXISTS "pan_status_matches_value";
ALTER TABLE "Person" ADD CONSTRAINT "pan_status_matches_value"
  CHECK (("panStatus" = 'NOT_AVAILABLE' AND "panCipher" IS NULL)
      OR ("panStatus" <> 'NOT_AVAILABLE' AND "panCipher" IS NOT NULL));

-- PRD §14.1 — Aadhaar Pending means no valid number is recorded.
ALTER TABLE "Person" DROP CONSTRAINT IF EXISTS "aadhaar_status_matches_value";
ALTER TABLE "Person" ADD CONSTRAINT "aadhaar_status_matches_value"
  CHECK (("aadhaarStatus" = 'PENDING' AND "aadhaarCipher" IS NULL)
      OR ("aadhaarStatus" <> 'PENDING' AND "aadhaarCipher" IS NOT NULL));

-- ---------------------------------------------------------------- Phase 2

-- ARCHITECTURE §7.1 — one active commercial allocation per Plot. A FROZEN Hold
-- still holds its Plot and goes back to ACTIVE on rejection, so it counts too
-- (audit DB13, 10 Nov 2026). Dropped first: IF NOT EXISTS keeps an old predicate.
DROP INDEX IF EXISTS "one_active_hold_per_plot";
CREATE UNIQUE INDEX "one_active_hold_per_plot"
  ON "Hold" ("plotId")
  WHERE "status" IN ('ACTIVE', 'FROZEN');

-- Sourced By names a Person exactly when it is not the 3% Club — the Hold
-- twin of sold_by_person_matches_type (audit DB14).
ALTER TABLE "Hold" DROP CONSTRAINT IF EXISTS "sourced_by_person_matches_type";
ALTER TABLE "Hold" ADD CONSTRAINT "sourced_by_person_matches_type"
  CHECK (("sourcedByType" = 'THREE_PERCENT_CLUB' AND "sourcedByPersonId" IS NULL)
      OR ("sourcedByType" <> 'THREE_PERCENT_CLUB' AND "sourcedByPersonId" IS NOT NULL));

-- DESIGN §8.2 — the Source Person goes with By Member / By Customer and with
-- nothing else; validateSource (domain/enquiry.ts) says the same (audit DB16).
ALTER TABLE "Enquiry" DROP CONSTRAINT IF EXISTS "enquiry_source_person_matches";
ALTER TABLE "Enquiry" ADD CONSTRAINT "enquiry_source_person_matches"
  CHECK ((("source" = 'BY_MEMBER') = ("sourceMemberId" IS NOT NULL))
     AND (("source" = 'BY_CUSTOMER') = ("sourceCustomerId" IS NOT NULL)));

-- PRD §7.1 / ARCHITECTURE §5.2 — one Active Enquiry per Person + Project + Plot,
-- and one Active general Enquiry per Person + Project. COALESCE is required
-- because Postgres treats NULL plotIds as distinct, which would let two
-- concurrent general Enquiries through.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_enquiry_per_person_project_plot"
  ON "Enquiry" ("personId", "projectId", (COALESCE("plotId", '')))
  WHERE "status" = 'ACTIVE';

-- PRD §8.3 — only one Pending Hold Request for the same Customer and Plot.
-- Different Customers may still request the same Plot.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_request_per_person_plot"
  ON "HoldRequest" ("personId", "plotId")
  WHERE "status" = 'PENDING';

-- PRD §20 — one Pending task per Record + Purpose.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_task_per_record_purpose"
  ON "Task" ("recordKind", "recordId", "purpose")
  WHERE "status" = 'PENDING';

-- PRD §16.2 — an irregular Plot's exact-area override carries a compulsory reason.
ALTER TABLE "Plot" DROP CONSTRAINT IF EXISTS "exact_area_needs_reason";
ALTER TABLE "Plot" ADD CONSTRAINT "exact_area_needs_reason"
  CHECK ("exactAreaSqFt" IS NULL OR ("exactAreaReason" IS NOT NULL AND length(btrim("exactAreaReason")) > 0));

ALTER TABLE "Plot" DROP CONSTRAINT IF EXISTS "area_is_positive";
ALTER TABLE "Plot" ADD CONSTRAINT "area_is_positive"
  CHECK ("areaSqFt" > 0 AND "areaSqYd" > 0 AND "areaSqM" > 0);

-- DESIGN §7.4 / PRD §15 — a sale-blocking restriction always states its reason.
ALTER TABLE "Plot" DROP CONSTRAINT IF EXISTS "restriction_needs_reason";
ALTER TABLE "Plot" ADD CONSTRAINT "restriction_needs_reason"
  CHECK ("restriction" NOT IN ('NOT_FOR_SALE', 'PLEDGE')
      OR ("restrictionReason" IS NOT NULL AND length(btrim("restrictionReason")) > 0));

-- PRD §16.2 — a Road boundary carries the road width, because that is what
-- decides the PLC band. What is on the other side of a non-road boundary is
-- the reference column, optional for every kind, so the old half of this rule
-- that demanded an adjacent Plot Number is gone with the column it named.
ALTER TABLE "PlotBoundary" DROP CONSTRAINT IF EXISTS "boundary_details_match_kind";
ALTER TABLE "PlotBoundary" ADD CONSTRAINT "boundary_details_match_kind"
  CHECK ("kind" <> 'ROAD' OR "roadWidthFt" IS NOT NULL);

-- PRD §16.3 — PLC is a percentage and is never negative.
ALTER TABLE "PlcComponent" DROP CONSTRAINT IF EXISTS "plc_percent_non_negative";
ALTER TABLE "PlcComponent" ADD CONSTRAINT "plc_percent_non_negative"
  CHECK ("percent" >= 0);

-- A Hold must expire after it starts.
ALTER TABLE "Hold" DROP CONSTRAINT IF EXISTS "hold_expiry_after_start";
ALTER TABLE "Hold" ADD CONSTRAINT "hold_expiry_after_start"
  CHECK ("expiresAt" > "startsAt");

-- A Person may not be merged into itself.
ALTER TABLE "Person" DROP CONSTRAINT IF EXISTS "merge_not_self";
ALTER TABLE "Person" ADD CONSTRAINT "merge_not_self"
  CHECK ("survivingPersonId" IS NULL OR "survivingPersonId" <> "id");

-- ---------------------------------------------------------------- Phase 3

-- ARCHITECTURE §7.1 — one active commercial allocation per Plot. The request
-- stage counts: a Plot Waiting for Booking Approval is already committed.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_booking_per_plot"
  ON "Booking" ("plotId")
  WHERE "status" IN ('REQUEST_PENDING', 'BOOKED', 'PAYMENT_COMPLETED', 'REFUND_PENDING', 'DELIVERED');

-- PRD §5.2 — the permanent Booking Number exists only after Accounts approval.
ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "booking_number_after_approval";
ALTER TABLE "Booking" ADD CONSTRAINT "booking_number_after_approval"
  CHECK (("status" IN ('REQUEST_PENDING', 'REQUEST_REJECTED', 'REQUEST_CANCELLED') AND "bookingNumber" IS NULL)
      OR ("status" NOT IN ('REQUEST_PENDING', 'REQUEST_REJECTED', 'REQUEST_CANCELLED') AND "bookingNumber" IS NOT NULL));

-- PRD §10.4 — Payment Received progress can never exceed 100%.
ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "payment_progress_within_bounds";
ALTER TABLE "Booking" ADD CONSTRAINT "payment_progress_within_bounds"
  CHECK ("paymentReceivedPercent" >= 0 AND "paymentReceivedPercent" <= 100);

-- PRD §11.3 — Sold By Member/Customer names the closer; 3% Club direct does not.
ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "sold_by_person_matches_type";
ALTER TABLE "Booking" ADD CONSTRAINT "sold_by_person_matches_type"
  CHECK (("soldByType" = 'THREE_PERCENT_CLUB' AND "soldByPersonId" IS NULL)
      OR ("soldByType" <> 'THREE_PERCENT_CLUB' AND "soldByPersonId" IS NOT NULL));

-- PRD §9.1 — one pending review version per Booking. Changing a frozen field
-- cancels this version before the next one is created.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_review_version_per_booking"
  ON "BookingReviewVersion" ("bookingId")
  WHERE "status" = 'PENDING';

-- A rejection always carries its reason (PRD §11.5).
ALTER TABLE "BookingReviewVersion" DROP CONSTRAINT IF EXISTS "rejection_needs_reason";
ALTER TABLE "BookingReviewVersion" ADD CONSTRAINT "rejection_needs_reason"
  CHECK ("status" <> 'REJECTED' OR "rejectReason" IS NOT NULL);

-- PRD §10.2 — exactly one live schedule, and at most one revision under review.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_schedule_per_booking"
  ON "PaymentScheduleVersion" ("bookingId")
  WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_schedule_per_booking"
  ON "PaymentScheduleVersion" ("bookingId")
  WHERE "status" = 'PENDING';

-- PRD §10.1 — an instalment carries a positive percentage and can never be
-- credited beyond what it scheduled; the surplus flows to the next instalment.
ALTER TABLE "PaymentInstalment" DROP CONSTRAINT IF EXISTS "instalment_percent_bounds";
ALTER TABLE "PaymentInstalment" ADD CONSTRAINT "instalment_percent_bounds"
  CHECK ("scheduledPercent" > 0 AND "receivedPercent" >= 0 AND "receivedPercent" <= "scheduledPercent");

-- PRD §12.2 — Payment Received This Time is incremental and always positive.
ALTER TABLE "PaymentReceivedEntry" DROP CONSTRAINT IF EXISTS "payment_entry_percent_positive";
ALTER TABLE "PaymentReceivedEntry" ADD CONSTRAINT "payment_entry_percent_positive"
  CHECK ("percent" > 0 AND "percent" <= 100);

-- PRD §10.3 / §24 — one ACTIVE Payment Reference No. globally, across Payment
-- Received and Payment Given, after normalisation. Superseded values remain.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_external_reference"
  ON "ExternalReference" ("normalisedKey")
  WHERE "status" = 'ACTIVE';

ALTER TABLE "ExternalReference" DROP CONSTRAINT IF EXISTS "reference_not_self_replacing";
ALTER TABLE "ExternalReference" ADD CONSTRAINT "reference_not_self_replacing"
  CHECK ("replacesId" IS NULL OR "replacesId" <> "id");

-- PRD §12.3 — one Primary Customer change under review at a time.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_customer_change_per_booking"
  ON "PrimaryCustomerChange" ("bookingId")
  WHERE "status" = 'PENDING';

ALTER TABLE "PrimaryCustomerChange" DROP CONSTRAINT IF EXISTS "customer_change_not_self";
ALTER TABLE "PrimaryCustomerChange" ADD CONSTRAINT "customer_change_not_self"
  CHECK ("fromPersonId" <> "toPersonId");

ALTER TABLE "BookingParty" DROP CONSTRAINT IF EXISTS "share_percent_bounds";
ALTER TABLE "BookingParty" ADD CONSTRAINT "share_percent_bounds"
  CHECK ("sharePercent" IS NULL OR ("sharePercent" > 0 AND "sharePercent" <= 100));
ALTER TABLE "HoldParty" DROP CONSTRAINT IF EXISTS "hold_share_percent_bounds";
ALTER TABLE "HoldParty" ADD CONSTRAINT "hold_share_percent_bounds"
  CHECK ("sharePercent" IS NULL OR ("sharePercent" > 0 AND "sharePercent" <= 100));

-- PRD §12.1 — a single final buyer may omit the share and is treated as 100%;
-- with two or more buyers every share is compulsory and the total is exactly
-- 100%. Deferred to commit time so a multi-row rewrite is judged as a whole.
CREATE OR REPLACE FUNCTION assert_booking_shares(b_id text, k "PartyKind") RETURNS void AS $$
DECLARE
  n int;
  missing int;
  total numeric;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE "sharePercent" IS NULL), COALESCE(sum("sharePercent"), 0)
    INTO n, missing, total
    FROM "BookingParty"
   WHERE "bookingId" = b_id AND "kind" = k AND "effectiveTo" IS NULL;

  IF n = 0 THEN
    RETURN;
  END IF;

  IF n = 1 THEN
    IF missing = 1 OR total = 100 THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'A single buyer must omit the ownership share or hold exactly 100%%, found %.', total;
  END IF;

  IF missing > 0 THEN
    RAISE EXCEPTION 'Every buyer needs an ownership share when two or more buyers exist.';
  END IF;

  IF total <> 100 THEN
    RAISE EXCEPTION 'Ownership shares must total exactly 100%%, found %.', total;
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_booking_shares() RETURNS trigger AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM assert_booking_shares(OLD."bookingId", OLD."kind");
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM assert_booking_shares(NEW."bookingId", NEW."kind");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "booking_shares_total_100" ON "BookingParty";
CREATE CONSTRAINT TRIGGER "booking_shares_total_100"
  AFTER INSERT OR UPDATE OR DELETE ON "BookingParty"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_booking_shares();

-- A current party set names each Person once and has one Primary, per kind
-- (validateShares says the same; audit DB07). Every writer closes the old
-- rows (effectiveTo) before inserting the new ones.
CREATE UNIQUE INDEX IF NOT EXISTS "one_current_party_per_person"
  ON "BookingParty" ("bookingId", "kind", "personId") WHERE "effectiveTo" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "one_current_primary_party"
  ON "BookingParty" ("bookingId", "kind") WHERE "effectiveTo" IS NULL AND "role" = 'PRIMARY';

-- PRD §10.2 / §11.4 — a live payment schedule totals exactly 100%. Superseded
-- and rejected versions are historical and are not re-judged.
CREATE OR REPLACE FUNCTION assert_schedule_total(v_id text) RETURNS void AS $$
DECLARE
  st "ScheduleStatus";
  total numeric;
BEGIN
  SELECT "status" INTO st FROM "PaymentScheduleVersion" WHERE "id" = v_id;
  IF st IS NULL OR st IN ('SUPERSEDED', 'REJECTED') THEN
    RETURN;
  END IF;

  SELECT COALESCE(sum("scheduledPercent"), 0) INTO total
    FROM "PaymentInstalment" WHERE "scheduleVersionId" = v_id;

  IF total <> 100 THEN
    RAISE EXCEPTION 'A payment schedule must total exactly 100%%, found %.', total;
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_schedule_instalment() RETURNS trigger AS $$
BEGIN
  PERFORM assert_schedule_total(COALESCE(NEW."scheduleVersionId", OLD."scheduleVersionId"));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_schedule_version() RETURNS trigger AS $$
BEGIN
  PERFORM assert_schedule_total(NEW."id");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "schedule_instalments_total_100" ON "PaymentInstalment";
CREATE CONSTRAINT TRIGGER "schedule_instalments_total_100"
  AFTER INSERT OR UPDATE OR DELETE ON "PaymentInstalment"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_schedule_instalment();

DROP TRIGGER IF EXISTS "schedule_version_total_100" ON "PaymentScheduleVersion";
CREATE CONSTRAINT TRIGGER "schedule_version_total_100"
  AFTER INSERT OR UPDATE ON "PaymentScheduleVersion"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_schedule_version();

-- ---------------------------------------------------------------- Phase 4

-- PRD §6.9 — only one current record per Booking, commission type and
-- beneficiary role. Superseded records stay, and stay visible.
CREATE UNIQUE INDEX IF NOT EXISTS "one_current_commission_per_key"
  ON "CommissionRecord" ("bookingId", "type", "beneficiaryRole")
  WHERE "isCurrent" = true;

-- v2.1 §13, §63 — a commission percentage is never negative. Direct is at
-- most 5%, Loyalty at most 3%, Buying Commission at most 5%. A Direct or Loyalty
-- line may have no percentage: the MD sets its amount in the worksheet (3 Dec 2026).
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "commission_percent_bounds";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "commission_percent_bounds"
  CHECK (("percent" IS NULL AND "type" IN ('DIRECT', 'LOYALTY'))
     OR ("percent" >= 0
         AND (("type" = 'LOYALTY' AND "percent" <= 3) OR ("type" <> 'LOYALTY' AND "percent" <= 5))));

-- PRD §14.8 — On Hold always names its reason, and no other state carries one.
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "hold_names_its_reason";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "hold_names_its_reason"
  CHECK (("eligibility" = 'ON_HOLD' AND "holdReason" IS NOT NULL)
      OR ("eligibility" <> 'ON_HOLD' AND "holdReason" IS NULL));

-- PRD §6.11 — Paid Early carries compulsory remarks; both paid states carry a
-- reference and a date.
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "paid_early_needs_remarks";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "paid_early_needs_remarks"
  CHECK ("payment" <> 'PAID_EARLY'
      OR ("paymentRemarks" IS NOT NULL AND length(btrim("paymentRemarks")) > 0));

ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "paid_states_carry_evidence";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "paid_states_carry_evidence"
  CHECK ("payment" NOT IN ('PAID', 'PAID_EARLY')
      OR ("paidOn" IS NOT NULL AND "externalReferenceId" IS NOT NULL));

-- A superseded record is no longer the current one (PRD §6.9).
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "superseded_is_not_current";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "superseded_is_not_current"
  CHECK ("supersededById" IS NULL OR "isCurrent" = false);

ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "commission_not_self_superseding";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "commission_not_self_superseding"
  CHECK ("supersededById" IS NULL OR "supersededById" <> "id");

-- PRD §19.5 — Not Applicable always states why.
ALTER TABLE "MemberProfile" DROP CONSTRAINT IF EXISTS "rera_not_applicable_needs_reason";
ALTER TABLE "MemberProfile" ADD CONSTRAINT "rera_not_applicable_needs_reason"
  CHECK ("reraStatus" <> 'NOT_APPLICABLE'
      OR ("reraNotApplicableReason" IS NOT NULL AND length(btrim("reraNotApplicableReason")) > 0));

ALTER TABLE "MemberProfile" DROP CONSTRAINT IF EXISTS "rera_registered_needs_number";
ALTER TABLE "MemberProfile" ADD CONSTRAINT "rera_registered_needs_number"
  CHECK ("reraStatus" <> 'REGISTERED' OR "reraNumber" IS NOT NULL);

-- One active bank per Person. The previous one is superseded, never deleted,
-- so what was paid to last month is still on file.
CREATE UNIQUE INDEX IF NOT EXISTS "one_verified_bank_per_person"
  ON "BankDetail" ("personId")
  WHERE "status" = 'VERIFIED';

CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_bank_per_person"
  ON "BankDetail" ("personId")
  WHERE "status" = 'PENDING';

-- An active bank still records who put it there and when.
ALTER TABLE "BankDetail" DROP CONSTRAINT IF EXISTS "verified_bank_names_its_checker";
ALTER TABLE "BankDetail" ADD CONSTRAINT "verified_bank_names_its_checker"
  CHECK ("status" <> 'VERIFIED' OR ("verifiedByRef" IS NOT NULL AND "verifiedAt" IS NOT NULL));

-- Dropped, not replaced. PRD §3.3 had bank entry and bank verification as two
-- different staff accounts; the owner removed the Accounts verification step,
-- so the one person who enters the details is also the one on record for them
-- and the maker/checker check would refuse every save.
ALTER TABLE "BankDetail" DROP CONSTRAINT IF EXISTS "bank_maker_checker_differ";


-- PRD §6.10 — one Sold By correction under review at a time, and it must
-- actually change the attribution.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_sold_by_correction_per_booking"
  ON "SoldByCorrection" ("bookingId")
  WHERE "status" = 'PENDING';

ALTER TABLE "SoldByCorrection" DROP CONSTRAINT IF EXISTS "sold_by_correction_changes_something";
ALTER TABLE "SoldByCorrection" ADD CONSTRAINT "sold_by_correction_changes_something"
  CHECK ("fromSoldByType" <> "toSoldByType"
      OR "fromSoldByPersonId" IS DISTINCT FROM "toSoldByPersonId");

-- PRD §11.3 — the same rule the Booking itself carries: Member and Customer
-- name the closer, a 3% Club direct close does not.
ALTER TABLE "SoldByCorrection" DROP CONSTRAINT IF EXISTS "sold_by_correction_person_matches_type";
ALTER TABLE "SoldByCorrection" ADD CONSTRAINT "sold_by_correction_person_matches_type"
  CHECK (("toSoldByType" = 'THREE_PERCENT_CLUB' AND "toSoldByPersonId" IS NULL)
      OR ("toSoldByType" <> 'THREE_PERCENT_CLUB' AND "toSoldByPersonId" IS NOT NULL));

-- ---------------------------------------------------------------- Phase 5

-- A schedule belongs to exactly one side: a Booking's Payment Received, or an
-- Acquisition's Payment Given. It is never both and never neither (PRD §1.2).
ALTER TABLE "PaymentScheduleVersion" DROP CONSTRAINT IF EXISTS "schedule_has_one_owner";
ALTER TABLE "PaymentScheduleVersion" ADD CONSTRAINT "schedule_has_one_owner"
  CHECK (("bookingId" IS NOT NULL AND "acquisitionId" IS NULL)
      OR ("bookingId" IS NULL AND "acquisitionId" IS NOT NULL));

CREATE UNIQUE INDEX IF NOT EXISTS "one_active_schedule_per_acquisition"
  ON "PaymentScheduleVersion" ("acquisitionId")
  WHERE "status" = 'ACTIVE' AND "acquisitionId" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_schedule_per_acquisition"
  ON "PaymentScheduleVersion" ("acquisitionId")
  WHERE "status" = 'PENDING' AND "acquisitionId" IS NOT NULL;

-- Sale commission hangs off a Booking, Buying Commission off an Acquisition.
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "commission_has_one_owner";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "commission_has_one_owner"
  CHECK (("bookingId" IS NOT NULL AND "acquisitionId" IS NULL)
      OR ("bookingId" IS NULL AND "acquisitionId" IS NOT NULL));

-- PRD §11.7 — Buying Commission is the acquisition side and nothing else is.
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "buying_commission_is_acquisition_side";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "buying_commission_is_acquisition_side"
  CHECK (("type" = 'BUYING' AND "acquisitionId" IS NOT NULL)
      OR ("type" <> 'BUYING' AND "bookingId" IS NOT NULL));

-- PRD §6.9 — one current record per Acquisition, type and beneficiary role.
CREATE UNIQUE INDEX IF NOT EXISTS "one_current_commission_per_acquisition_key"
  ON "CommissionRecord" ("acquisitionId", "type", "beneficiaryRole")
  WHERE "isCurrent" = true AND "acquisitionId" IS NOT NULL;

-- main-PRD §15 — one cancellation under review at a time.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_cancellation_per_booking"
  ON "CancellationRequest" ("bookingId")
  WHERE "status" = 'PENDING';

-- PRD §15.4 — a decision either records No Payment Received, or carries the
-- reference for the payment that existed. Never both, never neither.
ALTER TABLE "CancellationRequest" DROP CONSTRAINT IF EXISTS "refund_decision_evidence";
ALTER TABLE "CancellationRequest" ADD CONSTRAINT "refund_decision_evidence"
  CHECK ("status" <> 'APPROVED'
      OR ("noPaymentReceived" = true AND "externalReferenceId" IS NULL)
      OR ("noPaymentReceived" = false AND "externalReferenceId" IS NOT NULL));

-- PRD §5.3 — one Change Plot under review, and it must actually move the Plot.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_change_plot_per_booking"
  ON "ChangePlotRequest" ("bookingId")
  WHERE "status" = 'PENDING';

-- The replacement Plot is transactionally blocked while under review, so no two
-- requests may target the same one.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_change_plot_per_target"
  ON "ChangePlotRequest" ("toPlotId")
  WHERE "status" = 'PENDING';

ALTER TABLE "ChangePlotRequest" DROP CONSTRAINT IF EXISTS "change_plot_moves_somewhere";
ALTER TABLE "ChangePlotRequest" ADD CONSTRAINT "change_plot_moves_somewhere"
  CHECK ("fromPlotId" <> "toPlotId");

ALTER TABLE "ChangePlotRequest" DROP CONSTRAINT IF EXISTS "change_plot_percent_bounds";
ALTER TABLE "ChangePlotRequest" ADD CONSTRAINT "change_plot_percent_bounds"
  CHECK ("appliedPercent" IS NULL OR ("appliedPercent" >= 0 AND "appliedPercent" <= 100));

-- PRD §11.5 — a Plot or property may have only one active acquisition.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_acquisition_per_plot"
  ON "Acquisition" ("plotId")
  WHERE "status" IN ('PENDING_APPROVAL', 'APPROVED') AND "plotId" IS NOT NULL;

-- Exact active duplicates of an external property are hard-blocked; likely
-- duplicates are warned about in the service (PRD §11.5).
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_acquisition_per_property"
  ON "Acquisition" ("duplicateKey")
  WHERE "status" IN ('PENDING_APPROVAL', 'APPROVED') AND "duplicateKey" IS NOT NULL;

ALTER TABLE "Acquisition" DROP CONSTRAINT IF EXISTS "payment_given_within_bounds";
ALTER TABLE "Acquisition" ADD CONSTRAINT "payment_given_within_bounds"
  CHECK ("paymentGivenPercent" >= 0 AND "paymentGivenPercent" <= 100);

-- main-PRD §17.3 — a Buyback names the Booking it takes back; a Purchase for
-- Resale names the outside property instead.
ALTER TABLE "Acquisition" DROP CONSTRAINT IF EXISTS "acquisition_shape_matches_type";
ALTER TABLE "Acquisition" ADD CONSTRAINT "acquisition_shape_matches_type"
  CHECK (("type" = 'BUYBACK' AND "sourceBookingId" IS NOT NULL AND "plotId" IS NOT NULL)
      OR ("type" = 'PURCHASE_FOR_RESALE' AND "propertyName" IS NOT NULL AND "propertyNumber" IS NOT NULL));

-- PRD §11.3 — approval requires at least 20% Payment Given confirmed.
-- Dropped 7 Nov 2026: PRD §11.3 lets an APPROVED deal's Payment Given fall
-- below 20% on a correction (the Plot goes Not Available, or MD is asked to
-- act). This CHECK refused that write with a raw error, so neither branch
-- could run. The 20% rule applies at approval: canApproveAcquisition.
ALTER TABLE "Acquisition" DROP CONSTRAINT IF EXISTS "acquisition_approval_threshold";

ALTER TABLE "Acquisition" DROP CONSTRAINT IF EXISTS "acquisition_arranger_matches_type";
ALTER TABLE "Acquisition" ADD CONSTRAINT "acquisition_arranger_matches_type"
  CHECK (("arrangedByType" = 'THREE_PERCENT_CLUB' AND "arrangedByPersonId" IS NULL)
      OR ("arrangedByType" <> 'THREE_PERCENT_CLUB' AND "arrangedByPersonId" IS NOT NULL));

-- PRD §11.7 — the seller can never earn Buying Commission for arranging the
-- return of their own property.
ALTER TABLE "Acquisition" DROP CONSTRAINT IF EXISTS "seller_is_not_the_arranger";
ALTER TABLE "Acquisition" ADD CONSTRAINT "seller_is_not_the_arranger"
  CHECK ("arrangedByPersonId" IS NULL OR "arrangedByPersonId" <> "sellerPersonId");

ALTER TABLE "PaymentGivenEntry" DROP CONSTRAINT IF EXISTS "given_entry_percent_positive";
ALTER TABLE "PaymentGivenEntry" ADD CONSTRAINT "given_entry_percent_positive"
  CHECK ("percent" > 0 AND "percent" <= 100);

-- The sale-cap trigger only ever judged the Booking side; with a nullable
-- bookingId it must skip acquisition rows outright.
CREATE OR REPLACE FUNCTION trg_sale_commission_cap() RETURNS trigger AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD."bookingId" IS NOT NULL THEN
    PERFORM assert_sale_commission_cap(OLD."bookingId");
  END IF;
  IF TG_OP <> 'DELETE' AND NEW."bookingId" IS NOT NULL THEN
    PERFORM assert_sale_commission_cap(NEW."bookingId");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------- Phase 6

-- PRD §4.1 — one live completion per Booking. A reopened row stays as history.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_completion_per_booking"
  ON "BookingCompletion" ("bookingId")
  WHERE "reopenedAt" IS NULL;

-- main-PRD §18.4, §18.5 — each route carries its own fields and only its own.
ALTER TABLE "BookingCompletion" DROP CONSTRAINT IF EXISTS "completion_shape_matches_route";
ALTER TABLE "BookingCompletion" ADD CONSTRAINT "completion_shape_matches_route"
  CHECK (("route" = 'ALLOTMENT'
            AND "allotmentDate" IS NOT NULL AND "allotmentNumber" IS NOT NULL
            AND "allotmentGivenTo" IS NOT NULL AND "pattaStatus" IS NOT NULL
            AND "advocateName" IS NULL AND "registryDate" IS NULL)
      OR  ("route" = 'REGISTRY'
            AND "advocateName" IS NOT NULL AND "registryDate" IS NOT NULL
            AND "allotmentDate" IS NULL AND "allotmentNumber" IS NULL
            AND "allotmentGivenTo" IS NULL AND "pattaStatus" IS NULL
            AND "pattaDate" IS NULL));

-- main-PRD §18.4 — a Patta Date exists only where the Patta was issued.
ALTER TABLE "BookingCompletion" DROP CONSTRAINT IF EXISTS "patta_date_matches_status";
ALTER TABLE "BookingCompletion" ADD CONSTRAINT "patta_date_matches_status"
  CHECK ("pattaDate" IS NULL OR "pattaStatus" = 'YES');

-- PRD §4.4 — Delivered is the completed route, never a status set by itself.
CREATE OR REPLACE FUNCTION assert_delivered_has_completion(booking_id text) RETURNS void AS $$
DECLARE
  live int;
BEGIN
  SELECT COUNT(*) INTO live
    FROM "BookingCompletion"
   WHERE "bookingId" = booking_id AND "reopenedAt" IS NULL;
  IF live = 0 THEN
    RAISE EXCEPTION 'Delivered requires a completed Allotment or Registry route (PRD 4.4).';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_delivered_has_completion() RETURNS trigger AS $$
BEGIN
  IF NEW."status" = 'DELIVERED' THEN
    PERFORM assert_delivered_has_completion(NEW."id");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "booking_delivered_has_completion" ON "Booking";
CREATE CONSTRAINT TRIGGER "booking_delivered_has_completion"
  AFTER INSERT OR UPDATE OF "status" ON "Booking"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_delivered_has_completion();

-- PRD §22 — a Person is merged away into exactly one survivor, never into itself.
ALTER TABLE "PersonMergeRequest" DROP CONSTRAINT IF EXISTS "merge_two_distinct_persons";
ALTER TABLE "PersonMergeRequest" ADD CONSTRAINT "merge_two_distinct_persons"
  CHECK ("survivingPersonId" <> "mergedPersonId");

CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_merge_per_person"
  ON "PersonMergeRequest" ("mergedPersonId")
  WHERE "status" = 'PENDING';

-- The task number comes from a sequence, not from MAX(taskNo) + 1: two
-- unrelated Bookings crossing a milestone at the same instant create tasks in
-- separate transactions, so neither sees the other's row. Re-running this file
-- only ever moves the sequence forward.
CREATE SEQUENCE IF NOT EXISTS "task_no_seq";
SELECT setval(
  'task_no_seq',
  GREATEST(
    (SELECT last_value + 1 FROM "task_no_seq"),
    (SELECT COALESCE(MAX(CAST(substring("taskNo" FROM '[0-9]+$') AS INTEGER)), 0) + 1 FROM "Task")
  ),
  false
);

-- ------------------------------------------------------------------ PLC

-- PLC spec §3.5 — exactly one current published PLC version per Project. This
-- is what makes two simultaneous publishes safe: the second one is refused by
-- the database, not by a read-then-write check that can interleave.
CREATE UNIQUE INDEX IF NOT EXISTS "one_published_plc_version_per_project"
  ON "PlcRuleVersion" ("projectId")
  WHERE "status" = 'PUBLISHED';

-- PLC spec §3.4 — a superseded version is no longer published, a published one
-- carries its publish stamp, and no version supersedes itself.
ALTER TABLE "PlcRuleVersion" DROP CONSTRAINT IF EXISTS "plc_superseded_is_not_published";
ALTER TABLE "PlcRuleVersion" ADD CONSTRAINT "plc_superseded_is_not_published"
  CHECK ("supersededById" IS NULL OR "status" = 'SUPERSEDED');

ALTER TABLE "PlcRuleVersion" DROP CONSTRAINT IF EXISTS "plc_published_carries_its_stamp";
ALTER TABLE "PlcRuleVersion" ADD CONSTRAINT "plc_published_carries_its_stamp"
  CHECK ("status" = 'DRAFT'
      OR ("publishedAt" IS NOT NULL AND "effectiveFrom" IS NOT NULL));

ALTER TABLE "PlcRuleVersion" DROP CONSTRAINT IF EXISTS "plc_version_not_self_superseding";
ALTER TABLE "PlcRuleVersion" ADD CONSTRAINT "plc_version_not_self_superseding"
  CHECK ("supersededById" IS NULL OR "supersededById" <> "id");

-- PLC spec §7.2 / §11.1 — a superseded snapshot is not current, a correction
-- always names its reason and actor, and no snapshot supersedes itself.
ALTER TABLE "PlcSnapshot" DROP CONSTRAINT IF EXISTS "plc_snapshot_superseded_is_not_current";
ALTER TABLE "PlcSnapshot" ADD CONSTRAINT "plc_snapshot_superseded_is_not_current"
  CHECK ("supersededById" IS NULL OR "isCurrent" = false);

ALTER TABLE "PlcSnapshot" DROP CONSTRAINT IF EXISTS "plc_correction_names_reason_and_actor";
ALTER TABLE "PlcSnapshot" ADD CONSTRAINT "plc_correction_names_reason_and_actor"
  CHECK (("correctionReason" IS NULL AND "correctedBy" IS NULL)
      OR (length(btrim(COALESCE("correctionReason", ''))) > 0 AND "correctedBy" IS NOT NULL));

ALTER TABLE "PlcSnapshot" DROP CONSTRAINT IF EXISTS "plc_snapshot_not_self_superseding";
ALTER TABLE "PlcSnapshot" ADD CONSTRAINT "plc_snapshot_not_self_superseding"
  CHECK ("supersededById" IS NULL OR "supersededById" <> "id");

-- --------------------------------------------------------- Land Inquiry

-- Spec §6 — the Inquiry No. comes from a sequence. A row count or MAX+1 hands
-- two concurrent creators the same number; a sequence cannot.
CREATE SEQUENCE IF NOT EXISTS "land_inquiry_no_seq";

-- Spec §5, §28.1 — the source pair is exclusive. Member, Customer and 3% Club
-- name a Person the CRM already holds; Another Dealer names nobody and carries
-- only a mobile, so no Person row is ever created for one.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_source_pair";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_source_pair"
  CHECK ((("receivedFrom" IN ('MEMBER', 'CUSTOMER'))
            AND "sourcePersonId" IS NOT NULL AND "anotherDealerMobile" IS NULL)
      OR ("receivedFrom" = 'THREE_PERCENT_CLUB'
            AND "sourcePersonId" IS NULL AND "anotherDealerMobile" IS NULL)
      OR ("receivedFrom" = 'ANOTHER_DEALER'
            AND "sourcePersonId" IS NULL AND "anotherDealerMobile" IS NOT NULL));

-- Spec §22 — Working with a Rejected / Closed stage is the one combination the
-- business does not have. Closing sets both fields together.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_status_stage";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_status_stage"
  CHECK (NOT ("status" = 'WORKING' AND "stage" = 'REJECTED_CLOSED'));

-- Spec §28.1 — a map pin is a pair or it is nothing.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_map_pin_pair";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_map_pin_pair"
  CHECK (("latitude" IS NULL AND "longitude" IS NULL)
      OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180));

-- Spec §28.1 — a recorded measurement or value is positive. Zero is not a
-- smaller number here, it is a wrong one.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_positive_numbers";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_positive_numbers"
  CHECK (COALESCE("areaBigha", 1) > 0 AND COALESCE("areaBiswa", 1) > 0
     AND COALESCE("areaSqM", 1) > 0 AND COALESCE("areaSourceValue", 1) > 0
     AND COALESCE("frontageValue", 1) > 0 AND COALESCE("roadWidthValue", 1) > 0
     AND COALESCE("ownerAskingRate", 1) > 0 AND COALESCE("totalAskingValue", 1) > 0
     AND COALESCE("dlcRate", 1) > 0 AND COALESCE("expectedPurchaseRate", 1) > 0);

-- Spec §16 — a rate with no basis is not a rate anyone can act on, and a basis
-- with no rate describes nothing.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_rate_basis_paired";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_rate_basis_paired"
  CHECK (("ownerAskingRate" IS NULL) = ("ownerAskingRateBasis" IS NULL)
     AND ("dlcRate" IS NULL) = ("dlcRateBasis" IS NULL)
     AND ("expectedPurchaseRate" IS NULL) = ("expectedPurchaseRateBasis" IS NULL));

-- Spec §11 — the metric source unit and the value the user typed travel
-- together, and the canonical square metres exist whenever they do.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_metric_source_paired";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_metric_source_paired"
  CHECK (("areaSourceUnit" IS NULL) = ("areaSourceValue" IS NULL)
     AND ("areaSourceUnit" IS NULL OR "areaSqM" IS NOT NULL));

-- Spec §28.1 — a linear measurement always says what unit it is in.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_linear_units_paired";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_linear_units_paired"
  CHECK (("frontageValue" IS NULL) = ("frontageUnit" IS NULL)
     AND ("roadWidthValue" IS NULL) = ("roadWidthUnit" IS NULL));

-- Spec §4.6, §23.8 — an archived inquiry always names who archived it.
ALTER TABLE "LandInquiry" DROP CONSTRAINT IF EXISTS "land_inquiry_archive_names_actor";
ALTER TABLE "LandInquiry" ADD CONSTRAINT "land_inquiry_archive_names_actor"
  CHECK (("archivedAt" IS NULL) = ("archivedByRef" IS NULL));

-- Spec §8 — an owner row without a name records nothing.
ALTER TABLE "LandInquiryOwner" DROP CONSTRAINT IF EXISTS "land_inquiry_owner_named";
ALTER TABLE "LandInquiryOwner" ADD CONSTRAINT "land_inquiry_owner_named"
  CHECK (length(btrim("ownerName")) > 0);

-- Spec §4.5 — at most one Primary Owner per inquiry, enforced by the database
-- rather than by whoever remembers to clear the old flag first.
CREATE UNIQUE INDEX IF NOT EXISTS "land_inquiry_one_primary_owner"
  ON "LandInquiryOwner" ("landInquiryId")
  WHERE "isPrimary" = true;

-- Spec §10 — a Jamabandi row with all three identifiers blank is not a record.
ALTER TABLE "LandInquiryJamabandiEntry" DROP CONSTRAINT IF EXISTS "land_inquiry_jamabandi_row_not_blank";
ALTER TABLE "LandInquiryJamabandiEntry" ADD CONSTRAINT "land_inquiry_jamabandi_row_not_blank"
  CHECK (length(btrim(COALESCE("murbbaNo", ''))) > 0
      OR length(btrim(COALESCE("patharNo", ''))) > 0
      OR length(btrim(COALESCE("khasraNo", ''))) > 0);

-- ------------------------------------------------- Business Model v2.1 part 1

-- v2.1 §11 — the combined 4% cap is gone. Dropped here as well as in the
-- migration, so re-running this file on any database leaves no trace of it.
DROP TRIGGER IF EXISTS "sale_commission_within_4_percent" ON "CommissionRecord";
DROP FUNCTION IF EXISTS trg_sale_commission_cap();
DROP FUNCTION IF EXISTS assert_sale_commission_cap(text);

-- v2.1 §13 — Enabled ⇔ a rate; ceilings 5% Direct and 3% Loyalty; never 0%.
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "direct_enabled_has_rate";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "direct_enabled_has_rate"
  CHECK (("directEnabled" AND "directPercent" > 0 AND "directPercent" <= 5)
      OR (NOT "directEnabled" AND "directPercent" IS NULL));
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "loyalty_enabled_has_rate";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "loyalty_enabled_has_rate"
  CHECK (("loyaltyEnabled" AND "loyaltyPercent" > 0 AND "loyaltyPercent" <= 3)
      OR (NOT "loyaltyEnabled" AND "loyaltyPercent" IS NULL));

-- v2.1 §13 — Loyalty not lower than Direct needs the MD exception's written reason.
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "loyalty_exception_has_reason";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "loyalty_exception_has_reason"
  CHECK (NOT "loyaltyEnabled"
      OR ("directEnabled" AND "loyaltyPercent" < "directPercent")
      OR length(trim(coalesce("loyaltyExceptionReason", ''))) > 0);

-- SSOT §14, §16; CP §80 (2) — an approved version carries its approver and an
-- effective time no earlier than the approval; a sent one carries when it was
-- sent. APPROVED (waiting for a later Effective from) is held to the same.
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "commission_version_stamps";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "commission_version_stamps"
  CHECK (("status" NOT IN ('APPROVED', 'ACTIVE', 'SUPERSEDED')
          OR ("decidedByRef" IS NOT NULL AND "decidedAt" IS NOT NULL
              AND "effectiveFrom" IS NOT NULL AND "effectiveFrom" >= "decidedAt"))
     AND ("status" = 'DRAFT' OR "submittedAt" IS NOT NULL));

-- SSOT §14 — at most one Active, and at most one open version (Draft, Pending
-- or Approved-and-waiting) per Project. Dropped first so a re-run picks up the
-- widened predicate.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_commission_version_per_project"
  ON "ProjectCommissionVersion" ("projectId") WHERE "status" = 'ACTIVE';
DROP INDEX IF EXISTS "one_open_commission_version_per_project";
CREATE UNIQUE INDEX "one_open_commission_version_per_project"
  ON "ProjectCommissionVersion" ("projectId") WHERE "status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED');

-- CP §53 — MD approves a Paid Early only after Accounts asked for it.
ALTER TABLE "CommissionRecord" DROP CONSTRAINT IF EXISTS "paid_early_approval_follows_request";
ALTER TABLE "CommissionRecord" ADD CONSTRAINT "paid_early_approval_follows_request"
  CHECK ("earlyApprovedAt" IS NULL OR "earlyRequestedAt" IS NOT NULL);

-- v2.1 §21 — one Booking earns at most one Customer Loyalty.
CREATE UNIQUE INDEX IF NOT EXISTS "one_current_loyalty_per_booking"
  ON "CommissionRecord" ("bookingId") WHERE "type" = 'LOYALTY' AND "isCurrent" = true;

-- ------------------------------------------- Business Model v2 part 1c — Recovery

-- SSOT §91; CP §54 — a Recovery names its Accounts reference and falls due 15
-- calendar days after notice; a cleared one says how, by whom and when.
ALTER TABLE "Recovery" DROP CONSTRAINT IF EXISTS "recovery_has_reference";
ALTER TABLE "Recovery" ADD CONSTRAINT "recovery_has_reference"
  CHECK (length(btrim("reference")) > 0 AND length(btrim("reason")) > 0);
ALTER TABLE "Recovery" DROP CONSTRAINT IF EXISTS "recovery_due_fifteen_days";
ALTER TABLE "Recovery" ADD CONSTRAINT "recovery_due_fifteen_days"
  CHECK ("dueOn" = "noticeOn" + interval '15 days');
ALTER TABLE "Recovery" DROP CONSTRAINT IF EXISTS "recovery_cleared_stamps";
ALTER TABLE "Recovery" ADD CONSTRAINT "recovery_cleared_stamps"
  CHECK (("status" = 'OUTSTANDING' AND "clearedAt" IS NULL AND "clearedHow" IS NULL)
      OR ("status" = 'CLEARED' AND "clearedAt" IS NOT NULL AND "clearedByRef" IS NOT NULL
          AND "clearedHow" IS NOT NULL
          AND ("clearedHow" <> 'SET_OFF' OR "setOffRecordId" IS NOT NULL)));

-- One open Recovery per invalid benefit.
CREATE UNIQUE INDEX IF NOT EXISTS "one_outstanding_recovery_per_record"
  ON "Recovery" ("commissionRecordId") WHERE "status" = 'OUTSTANDING';

-- ---------------------------------------------- Royalty Tokens (docss/11)

-- docss/11 §1, §2 — whole tokens, bounded to the range the service accepts.
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "royalty_tokens_range";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "royalty_tokens_range"
  CHECK ("royaltyTokensPerAward" IS NULL OR "royaltyTokensPerAward" BETWEEN 1 AND 1000000);
ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "booking_royalty_tokens_range";
ALTER TABLE "Booking" ADD CONSTRAINT "booking_royalty_tokens_range"
  CHECK ("royaltyTokensPerAward" IS NULL OR "royaltyTokensPerAward" BETWEEN 1 AND 1000000);

-- A released award has posted; a reversed one says when.
ALTER TABLE "RoyaltyAward" DROP CONSTRAINT IF EXISTS "royalty_award_shape";
ALTER TABLE "RoyaltyAward" ADD CONSTRAINT "royalty_award_shape"
  CHECK ("tokens" BETWEEN 1 AND 1000000 AND "postings" >= 0
     AND ("state" <> 'RELEASED' OR ("releasedAt" IS NOT NULL AND "postings" > 0))
     AND ("state" <> 'REVERSED' OR ("reversedAt" IS NOT NULL AND length(btrim(coalesce("reversalReason", ''))) > 0)));

-- SSOT §74 — the one lifetime opportunity: one live award per Customer.
CREATE UNIQUE INDEX IF NOT EXISTS "one_live_royalty_award_per_customer"
  ON "RoyaltyAward" ("customerProfileId") WHERE "state" <> 'REVERSED';

-- Signs are fixed by kind, and each kind names what it is about.
ALTER TABLE "TokenLedgerEntry" DROP CONSTRAINT IF EXISTS "token_entry_shape";
ALTER TABLE "TokenLedgerEntry" ADD CONSTRAINT "token_entry_shape"
  CHECK (abs("tokens") BETWEEN 1 AND 1000000
     AND (("kind" IN ('AWARD_POSTED', 'REDEMPTION_CORRECTED')) = ("tokens" > 0))
     AND (("kind" IN ('AWARD_POSTED', 'AWARD_REVERSED')) = ("awardId" IS NOT NULL AND "cycle" IS NOT NULL))
     AND (("kind" IN ('REDEMPTION', 'REDEMPTION_CORRECTED')) = ("redemptionId" IS NOT NULL))
     AND ("kind" NOT IN ('AWARD_REVERSED', 'REDEMPTION_CORRECTED') OR "reversesEntryId" IS NOT NULL));

-- docss/11 §2 — append-only: an entry is never changed; a correction is a new
-- linked entry. (The test purge and the reset script may still delete rows.)
CREATE OR REPLACE FUNCTION token_ledger_no_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Token ledger entries are append-only; record a reversal instead.';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS token_ledger_append_only ON "TokenLedgerEntry";
CREATE TRIGGER token_ledger_append_only BEFORE UPDATE ON "TokenLedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION token_ledger_no_update();

-- A redemption names its recipient; a correction says who, when and why; an MD
-- decision is stamped.
ALTER TABLE "TokenRedemption" DROP CONSTRAINT IF EXISTS "token_redemption_shape";
ALTER TABLE "TokenRedemption" ADD CONSTRAINT "token_redemption_shape"
  CHECK ("tokens" BETWEEN 1 AND 1000000
     AND ("recipient" = 'SELF' OR length(btrim(coalesce("recipientName", ''))) > 0)
     AND ("state" <> 'CORRECTED'
          OR ("correctedAt" IS NOT NULL AND "correctedByRef" IS NOT NULL
              AND length(btrim(coalesce("correctionReason", ''))) > 0))
     AND ("state" <> 'REJECTED' OR ("decidedAt" IS NOT NULL AND "decidedByRef" IS NOT NULL)));

ALTER TABLE "TokenAllocation" DROP CONSTRAINT IF EXISTS "token_allocation_positive";
ALTER TABLE "TokenAllocation" ADD CONSTRAINT "token_allocation_positive"
  CHECK ("tokens" BETWEEN 1 AND 1000000 AND ("voidedAt" IS NULL OR length(btrim(coalesce("voidReason", ''))) > 0));

-- ------------------------------------ Business Model v2 part 3 — Trip Reward

-- CP §7.2 — an Enabled Trip Programme has a target, a composition within it and
-- its references; a Disabled one carries none of that (Disabled is not "0").
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "trip_enabled_has_settings";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "trip_enabled_has_settings"
  CHECK (("tripEnabled"
          AND "tripTotalTarget" > 0
          AND "tripMinOwnCredits" BETWEEN 0 AND "tripTotalTarget"
          AND "tripMaxReferenceCredits" BETWEEN 0 AND "tripTotalTarget"
          AND length(btrim(coalesce("tripProgrammeCode", ''))) > 0
          AND length(btrim(coalesce("tripProgrammeVersionRef", ''))) > 0
          AND length(btrim(coalesce("tripTermsVersionRef", ''))) > 0
          AND ("tripWindDownAt" IS NULL OR ("tripCutOffAt" IS NOT NULL AND "tripWindDownAt" >= "tripCutOffAt")))
      OR (NOT "tripEnabled" AND "tripTotalTarget" IS NULL AND "tripMinOwnCredits" IS NULL
          AND "tripMaxReferenceCredits" IS NULL));

-- CP §7.4; UAT SET-10 — a Trip-enabled version is approved only after its economics review.
ALTER TABLE "ProjectCommissionVersion" DROP CONSTRAINT IF EXISTS "trip_needs_economics_review";
ALTER TABLE "ProjectCommissionVersion" ADD CONSTRAINT "trip_needs_economics_review"
  CHECK (NOT "tripEnabled" OR "status" NOT IN ('APPROVED', 'ACTIVE', 'SUPERSEDED')
      OR ("economicsReviewedAt" IS NOT NULL AND "economicsReviewedByRef" IS NOT NULL));

-- SSOT §43; CP §25.3, §80 (9) — one Own-Sale Credit per Member + unit +
-- programme across every sale type and version; one live per Booking.
CREATE UNIQUE INDEX IF NOT EXISTS "one_own_sale_credit_per_member_unit_programme"
  ON "TripCredit" ("memberProfileId", "projectId", "programmeCode", "creditPlotId")
  WHERE "creditType" = 'OWN_SALE' AND "state" <> 'REVERSED';
CREATE UNIQUE INDEX IF NOT EXISTS "one_live_own_sale_credit_per_booking"
  ON "TripCredit" ("sourceBookingId") WHERE "creditType" = 'OWN_SALE' AND "state" <> 'REVERSED';
-- SSOT §49; CP §80 (6) — one lifetime Reference Credit per introduced Member.
CREATE UNIQUE INDEX IF NOT EXISTS "one_reference_credit_per_introduced_member"
  ON "TripCredit" ("introducedMemberId") WHERE "creditType" = 'REFERENCE' AND "state" <> 'REVERSED';

ALTER TABLE "TripCredit" DROP CONSTRAINT IF EXISTS "trip_credit_stamps";
ALTER TABLE "TripCredit" ADD CONSTRAINT "trip_credit_stamps"
  CHECK (("creditType" <> 'REFERENCE' OR "introducedMemberId" IS NOT NULL)
     -- Credits do not expire (owner, 27 Oct 2026), so expiresAt is no longer required.
     AND ("state" IN ('PENDING', 'REVERSED') OR "qualifiedAt" IS NOT NULL)
     AND ("state" NOT IN ('ALLOCATED', 'USED') OR "bucketId" IS NOT NULL)
     AND ("state" <> 'USED' OR "usedAt" IS NOT NULL)
     AND ("state" <> 'REVERSED' OR ("reversedAt" IS NOT NULL AND length(btrim(coalesce("reversalReason", ''))) > 0)));

-- CP §80 (10) — one open bucket per Member + programme.
CREATE UNIQUE INDEX IF NOT EXISTS "one_open_trip_bucket"
  ON "TripBucket" ("memberProfileId", "projectId", "programmeCode") WHERE "state" = 'OPEN';

-- A Reward goes straight from Earned to Delivered (TRAVELLED) with no booking
-- details (owner, 27 Oct 2026), so only BOOKED still needs them.
ALTER TABLE "TripReward" DROP CONSTRAINT IF EXISTS "trip_reward_stamps";
ALTER TABLE "TripReward" ADD CONSTRAINT "trip_reward_stamps"
  CHECK (("state" <> 'BOOKED' OR ("bookingReference" IS NOT NULL AND "bookedAt" IS NOT NULL AND "recipient" IS NOT NULL))
     AND ("state" <> 'TRAVELLED' OR "travelledAt" IS NOT NULL)
     AND ("state" NOT IN ('BOOKED', 'TRAVELLED') OR "recipient" <> 'NON_FAMILY' OR "recipientApprovedAt" IS NOT NULL));

-- ---------------------------------------------------------------- Part 4 controls

-- CP §58 — one live declaration per staff Person + relative; nobody is their own relative.
CREATE UNIQUE INDEX IF NOT EXISTS "one_live_staff_relative"
  ON "StaffRelative" ("staffPersonId", "relativePersonId") WHERE "endedAt" IS NULL;
ALTER TABLE "StaffRelative" DROP CONSTRAINT IF EXISTS "staff_relative_stamps";
ALTER TABLE "StaffRelative" ADD CONSTRAINT "staff_relative_stamps"
  CHECK ("staffPersonId" <> "relativePersonId"
     AND ("endedAt" IS NULL OR ("endedByRef" IS NOT NULL AND length(btrim(coalesce("endReason", ''))) > 0)));

-- CP §58, §78, §79 — a decided conflict review names who decided, when and why.
ALTER TABLE "StaffConflictReview" DROP CONSTRAINT IF EXISTS "staff_conflict_stamps";
ALTER TABLE "StaffConflictReview" ADD CONSTRAINT "staff_conflict_stamps"
  CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')
     AND ("status" = 'PENDING' OR ("decidedByRef" IS NOT NULL AND "decidedAt" IS NOT NULL
          AND length(btrim(coalesce("decisionNote", ''))) > 0)));

-- CP §55, §78 — a circumvention decision is audited with its reason.
ALTER TABLE "CircumventionReview" DROP CONSTRAINT IF EXISTS "circumvention_stamps";
ALTER TABLE "CircumventionReview" ADD CONSTRAINT "circumvention_stamps"
  CHECK (cardinality("indicators") > 0
     AND ("status" = 'PENDING_REVIEW' OR ("decidedByRef" IS NOT NULL AND "decidedAt" IS NOT NULL
          AND length(btrim(coalesce("reason", ''))) > 0)));

-- SSOT §22 — a payer reference belongs to a named third-party payer.
ALTER TABLE "PaymentReceivedEntry" DROP CONSTRAINT IF EXISTS "third_party_payer_named";
ALTER TABLE "PaymentReceivedEntry" ADD CONSTRAINT "third_party_payer_named"
  CHECK ("payerReference" IS NULL OR length(btrim(coalesce("payerName", ''))) > 0);

-- ---------------------------------------------------------------- From migrations
-- These two lived only in migrations, so a db push + db:constraints database
-- had neither (audit DB06). Same names, so a migrated database is unchanged.

-- 20260824090000 — a NULL threshold does not collide in the plain unique, which
-- would let a Project configure Park Facing twice.
CREATE UNIQUE INDEX IF NOT EXISTS "PlcComponent_ruleVersionId_category_unbanded_key"
  ON "PlcComponent" ("ruleVersionId", "category")
  WHERE "threshold" IS NULL;

-- 20260916120000 — a Project Code is typed once and never changes.
CREATE OR REPLACE FUNCTION "project_code_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."projectCode" IS DISTINCT FROM OLD."projectCode" THEN
    RAISE EXCEPTION 'The Project Code cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "Project_projectCode_immutable" ON "Project";
CREATE TRIGGER "Project_projectCode_immutable"
  BEFORE UPDATE OF "projectCode" ON "Project"
  FOR EACH ROW EXECUTE FUNCTION "project_code_immutable"();

-- Owner, 10 Nov 2026 — one payment step per kind and target waits for MD at a
-- time: a second Payment Received on the same Booking, or a second payout of
-- the same commission, is refused until the first is decided.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_payment_approval"
  ON "PaymentApproval" ("kind", "targetKey") WHERE "status" = 'PENDING';

-- City Master (owner, 17 Nov 2026) — no two cities share a name, whatever the
-- case: "Nohar" and "NOHAR" are one city.
CREATE UNIQUE INDEX IF NOT EXISTS "City_name_lower_key" ON "City" (lower("name"));

-- Confidential payment trial (revised brief §4.3, §7) — one pending payment claim per
-- reference, and a claim names the Payment Received entry it verified exactly
-- when it is approved.
CREATE UNIQUE INDEX IF NOT EXISTS "one_pending_verification_reference"
  ON "PaymentVerificationRequest" ("referenceKey") WHERE "status" = 'PENDING';
ALTER TABLE "PaymentVerificationRequest" DROP CONSTRAINT IF EXISTS "verification_entry_matches_status";
ALTER TABLE "PaymentVerificationRequest" ADD CONSTRAINT "verification_entry_matches_status"
  CHECK (("status" = 'APPROVED') = ("paymentEntryId" IS NOT NULL));
