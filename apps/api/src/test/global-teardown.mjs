export default async function globalTeardown() {
  await globalThis.__WB_PG__?.stop();
}
