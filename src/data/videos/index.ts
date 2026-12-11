// Revision videos: metadata here, each video's scenes loaded on demand (they're big).
export type VideoMeta = { id: string; title: string; subject: string; topic: string; codes: string[]; minutes: number; color?: string; load: () => Promise<{ default: unknown }> };
export const VIDEOS: VideoMeta[] = [
  { id: "phys-3511-basics", title: "Charge, current, pd and resistance", subject: "Physics", topic: "Basics of electricity", codes: ["3.5.1.1a", "3.5.1.1b"], minutes: 14, color: "#2b6cd8", load: () => import("./phys-3511-basics.json") },
  { id: "phys-3515-potential-divider", title: "Potential dividers", subject: "Physics", topic: "Potential divider", codes: ["3.5.1.5a", "3.5.1.3c"], minutes: 7, color: "#1f9d55", load: () => import("./phys-3515-potential-divider.json") },
  { id: "phys-3516-emf", title: "emf and internal resistance", subject: "Physics", topic: "Electromotive force and internal resistance", codes: ["3.5.1.6a", "3.5.1.6b"], minutes: 8, color: "#e0483e", load: () => import("./phys-3516-emf.json") },
  { id: "econ-macro-test-adas-debt", title: "Macro test: AD/AS, deficit and debt", subject: "Economics", topic: "Aggregate demand and supply; fiscal deficit and national debt", codes: ["2.2", "2.3", "4.5.3b", "4.5.3e", "4.5.3f"], minutes: 11, color: "#30a46c", load: () => import("./econ-macro-test-adas-debt.json") },
];
