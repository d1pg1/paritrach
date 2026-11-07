-- CreateEnum
CREATE TYPE "Competition" AS ENUM ('LEAGUE', 'CUP');

-- CreateEnum
CREATE TYPE "CupStage" AS ENUM ('QUALIFICATION', 'ROUND_OF_16', 'QUARTER_FINAL', 'SEMI_FINAL', 'FINAL');

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "competition" "Competition" NOT NULL DEFAULT 'LEAGUE',
ADD COLUMN     "cupStage" "CupStage";

-- CreateTable
CREATE TABLE "CupBracketSlot" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT,
    "position" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CupBracketSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CupTieOverride" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT,
    "stage" "CupStage" NOT NULL,
    "slot" INTEGER NOT NULL,
    "winnerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CupTieOverride_pkey" PRIMARY KEY ("id")
);

-- Partial unique indexes to handle NULL seasonId correctly
CREATE UNIQUE INDEX "cbs_current_pos_uniq" ON "CupBracketSlot"("position") WHERE ("seasonId" IS NULL);
CREATE UNIQUE INDEX "cbs_season_pos_uniq" ON "CupBracketSlot"("seasonId", "position") WHERE ("seasonId" IS NOT NULL);
CREATE UNIQUE INDEX "cto_current_uniq" ON "CupTieOverride"("stage", "slot") WHERE ("seasonId" IS NULL);
CREATE UNIQUE INDEX "cto_season_uniq" ON "CupTieOverride"("seasonId", "stage", "slot") WHERE ("seasonId" IS NOT NULL);

-- AddForeignKey
ALTER TABLE "CupBracketSlot" ADD CONSTRAINT "CupBracketSlot_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CupBracketSlot" ADD CONSTRAINT "CupBracketSlot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CupTieOverride" ADD CONSTRAINT "CupTieOverride_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CupTieOverride" ADD CONSTRAINT "CupTieOverride_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
