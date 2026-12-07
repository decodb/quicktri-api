/*
  Warnings:

  - A unique constraint covering the columns `[triviaId]` on the table `category` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `triviaId` to the `category` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "category" ADD COLUMN     "triviaId" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "category_triviaId_key" ON "category"("triviaId");
