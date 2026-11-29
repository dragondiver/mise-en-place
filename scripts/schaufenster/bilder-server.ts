/**
 * Liefert die Rezeptfotos aus scripts/schaufenster/bilder/ auf http://localhost:3100.
 * Das Seed trägt diese Adressen als Rezeptbild ein, damit am Produktcode nichts
 * geändert werden muss (mise-en-place#264). screenshots.ts startet den Server selbst;
 * für den iOS-Simulator läuft er von Hand:
 *   npx tsx scripts/schaufenster/bilder-server.ts
 */
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ordner = path.join(path.dirname(fileURLToPath(import.meta.url)), "bilder");

export function starteBilderServer(port = 3100): Promise<Server> {
  const server = createServer(async (req, res) => {
    const name = path.basename((req.url ?? "").split("?")[0]);
    if (!/^[a-z0-9-]+\.jpg$/.test(name)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const daten = await readFile(path.join(ordner, name));
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store" }).end(daten);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (process.argv[1] && /bilder-server\.ts$/.test(process.argv[1])) {
  starteBilderServer().then(() => console.log("Rezeptfotos auf http://localhost:3100"));
}
