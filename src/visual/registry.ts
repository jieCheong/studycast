import { Bars, Network, Process, Plot, type Props } from "./renderers";
import type { Spec } from "../../backend/src/visual/schema";
export const titles: Record<string, string> = { merge: "Merge sort", bubble: "Bubble sort", insertion: "Insertion sort", quick: "Quick sort", binary: "Binary search", bst: "Binary search tree", bfs: "Breadth-first search", dfs: "Depth-first search", dijkstra: "Dijkstra’s shortest paths", process: "Process diagram", plot: "Function plot" };
export const renderers: Record<Spec["kind"], React.ComponentType<Props>> = { merge: Bars, bubble: Bars, insertion: Bars, quick: Bars, binary: Bars, bst: Network, bfs: Network, dfs: Network, dijkstra: Network, process: Process, plot: Plot };
