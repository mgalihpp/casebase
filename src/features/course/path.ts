import type { CaseNode } from "./schemas";

export type NodeStatus = "done" | "current" | "retry" | "locked";

// Kasus tuntas ketika semua misi dan interogasinya selesai. Kotak bukti bersifat
// opsional, jadi tidak ikut dihitung. Dipakai peta, berkas, lencana, dan profil
// agar semuanya sepakat kapan sebuah kasus selesai.
export function isCaseComplete(nodes: CaseNode[], completedKeys: Set<string>) {
  const steps = nodes.filter((node) => node.type !== "chest");
  return steps.length > 0 && steps.every((node) => completedKeys.has(node.key));
}

// Memilih kasus yang dimuat. Tanpa permintaan: kasus pertama yang belum tuntas,
// atau yang terakhir jika semua tuntas. Dengan permintaan: kasus itu, asal sudah
// terbuka. Karena itu kasus yang baru dituntaskan tetap bisa dimuat sampai misinya selesai.
export function pickCaseIndex(
  caseIds: string[],
  complete: boolean[],
  requestedId?: string,
): { index: number } | { error: "not-found" | "locked" } {
  const firstOpen = complete.findIndex((done) => !done);
  const currentIndex = firstOpen === -1 ? caseIds.length - 1 : firstOpen;
  if (requestedId === undefined) return { index: currentIndex };
  const index = caseIds.indexOf(requestedId);
  if (index === -1) return { error: "not-found" };
  if (index > currentIndex) return { error: "locked" };
  return { index };
}

// Jumlah node berstatus selesai, sama dengan hitungan di peta belajar.
export function countDoneNodes(nodes: CaseNode[], completedKeys: Set<string>) {
  const statuses = computeNodeStatuses(nodes, completedKeys, new Set());
  let done = 0;
  for (const status of statuses.values()) if (status === "done") done += 1;
  return done;
}

// Status tiap node dihitung dari node yang sudah selesai. Node kotak bukti
// tidak menahan jalur: ia berstatus selesai begitu node sebelumnya selesai,
// sedangkan klaim hadiahnya dicatat terpisah dan boleh dilewati.
// Node aktif yang pernah gagal diberi status "retry" agar pengguna tahu harus mengulang.
export function computeNodeStatuses(
  nodes: CaseNode[],
  completedKeys: Set<string>,
  failedKeys: Set<string>,
): Map<string, NodeStatus> {
  const statuses = new Map<string, NodeStatus>();
  let previousDone = true;
  let activeAssigned = false;

  for (const node of nodes) {
    const done: boolean =
      node.type === "chest" ? previousDone : completedKeys.has(node.key);

    if (done) {
      statuses.set(node.key, "done");
    } else if (!activeAssigned) {
      statuses.set(node.key, failedKeys.has(node.key) ? "retry" : "current");
      activeAssigned = true;
    } else {
      statuses.set(node.key, "locked");
    }
    previousDone = done;
  }

  return statuses;
}

// Berkas berisi bukti dari misi yang sudah selesai, sama dengan yang dijanjikan
// di briefing. Tersangka tampil menjelang interogasi, yaitu setelah semua misi
// biasa selesai.
export function unlockedClues(
  nodes: CaseNode[],
  completedKeys: Set<string>,
  tersangka: string[],
) {
  const bukti = nodes.flatMap((node) =>
    node.type !== "chest" && node.bukti && completedKeys.has(node.key)
      ? [node.bukti]
      : [],
  );
  const missionsDone = nodes
    .filter((node) => node.type === "mission")
    .every((node) => completedKeys.has(node.key));
  return { bukti, tersangka: missionsDone ? tersangka : [] };
}

// Query yang dipakai di kasus, urut sesuai misi di peta.
export function caseQueries(nodes: CaseNode[], stored: Record<string, string>) {
  return nodes.flatMap((node) => {
    const query = stored[node.key];
    if (node.type === "chest" || !query) return [];
    return [
      {
        key: node.key,
        title: node.title ?? (node.type === "boss" ? "Interogasi" : "Misi"),
        query,
      },
    ];
  });
}
