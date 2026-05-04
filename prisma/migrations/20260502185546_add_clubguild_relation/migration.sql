-- CreateTable
CREATE TABLE "Pro" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "discordName" TEXT NOT NULL,
    "proName" TEXT NOT NULL,
    "proId" TEXT NOT NULL,
    "discordId" TEXT NOT NULL,
    "clubGuildId" INTEGER NOT NULL,
    CONSTRAINT "Pro_clubGuildId_fkey" FOREIGN KEY ("clubGuildId") REFERENCES "ClubGuild" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ClubGuild" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Pro_proId_key" ON "Pro"("proId");

-- CreateIndex
CREATE UNIQUE INDEX "Pro_discordId_key" ON "Pro"("discordId");
