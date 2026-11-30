-- CreateTable
CREATE TABLE "CommissionPayoutBasis" (
    "bookingId" TEXT NOT NULL,
    "type" "CommissionType" NOT NULL,
    "beneficiaryRole" "BeneficiaryRole" NOT NULL,
    "payoutCipher" TEXT NOT NULL,
    "setByRef" TEXT NOT NULL,
    "setAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionPayoutBasis_pkey" PRIMARY KEY ("bookingId","type","beneficiaryRole")
);

-- AddForeignKey
ALTER TABLE "CommissionPayoutBasis" ADD CONSTRAINT "CommissionPayoutBasis_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

