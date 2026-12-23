import { maxSteps, specSchema, type Spec } from "./schema";
export type Frame = {
    values: number[];
    active: number[];
    line: number;
    note: string;
    comparisons: number;
    writes: number;
    sequence: number[];
    links: number[][];
    distances: (number | null)[];
    result?: number;
};
export const code: Record<Spec["kind"], string[]> = {
    merge: ["split range at midpoint", "sort both halves", "compare next items", "move smaller item into place", "return sorted range"],
    bubble: ["scan unsorted range", "compare neighbors", "swap if out of order", "finish"],
    insertion: ["take next element", "compare with predecessor", "move left", "finish"],
    quick: ["choose last item as pivot", "compare against pivot", "partition around pivot", "finish"],
    binary: ["set lower and upper bounds", "compare middle with target", "narrow search range", "return index or −1"],
    bfs: ["enqueue start", "remove front", "enqueue unseen neighbor", "finish"],
    dfs: ["push start", "visit next node", "descend into unseen neighbor", "return"],
    dijkstra: ["set start distance to zero", "settle closest unseen node", "relax incident edge", "finish"],
    bst: ["start at root", "compare keys", "attach new leaf", "visit in chosen order", "finish"],
    process: ["begin", "advance to next stage", "finish"],
    plot: ["choose x range", "evaluate function", "finish"]
};
export function run(raw: Spec): Frame[] {
    const s = specSchema.parse(raw);
    const a = "values" in s ? [...s.values] : [];
    const frames: Frame[] = [], sequence: number[] = [], links: number[][] = [], distances: (number | null)[] = [];
    let comparisons = 0, writes = 0;
    function add(line: number, note: string, active: number[] = [], result?: number) {
        if (frames.length >= maxSteps)
            throw Error("Simulation exceeds step budget");
        frames.push({ line, note, active, values: [...a], sequence: [...sequence], links: links.map(e => [...e]), distances: [...distances], comparisons, writes, result });
    }
    function merge(lo: number, end: number) {
        if (end - lo < 2)
            return;
        const mid = Math.floor((lo + end) / 2);
        add(0, "Split positions " + (lo + 1) + "–" + end + " after position " + mid + ".", [lo, mid, end - 1]);
        merge(lo, mid);
        merge(mid, end);
        let left = lo, right = mid;
        add(1, "Both halves are sorted. Merge them from left to right.", [lo, mid]);
        while (left < right && right < end) {
            comparisons++;
            add(2, "Compare " + a[left] + " with " + a[right] + ".", [left, right]);
            if (a[left] <= a[right])
                add(3, "Keep " + a[left] + " on the left.", [left]);
            else {
                const value = a.splice(right, 1)[0];
                a.splice(left, 0, value);
                writes += right - left + 1;
                right++;
                add(3, "Move " + value + " before the larger items.", [left]);
            }
            left++;
        }
        add(4, "Positions " + (lo + 1) + "–" + end + " are sorted.", Array.from({ length: end - lo }, (_, i) => lo + i));
    }
    if (s.kind === "merge") {
        add(0, "Start with " + a.length + " values.");
        merge(0, a.length);
        if (a.length === 1)
            add(4, "One item is already sorted.", [0]);
    }
    else if (s.kind === "bubble" || s.kind === "insertion" || s.kind === "quick") {
        const swap = (i: number, j: number) => {
            if (i === j)
                return;
            [a[i], a[j]] = [a[j], a[i]];
            writes += 2;
            add(2, "Swap " + a[j] + " and " + a[i] + ".", [i, j]);
        };
        add(0, "Start with " + a.length + " values.");
        if (s.kind === "bubble") {
            for (let end = a.length - 1; end > 0; end--) {
                let moved = false;
                for (let i = 0; i < end; i++) {
                    comparisons++;
                    add(1, "Compare neighbors " + a[i] + " and " + a[i + 1] + ".", [i, i + 1]);
                    if (a[i] > a[i + 1]) {
                        swap(i, i + 1);
                        moved = true;
                    }
                }
                if (!moved)
                    break;
                add(0, a[end] + " is in its final position.", [end]);
            }
        }
        else if (s.kind === "insertion") {
            for (let i = 1; i < a.length; i++) {
                add(0, "Insert " + a[i] + " into the sorted prefix.", [i]);
                for (let j = i; j > 0; j--) {
                    comparisons++;
                    add(1, "Compare " + a[j] + " to its left neighbor " + a[j - 1] + ".", [j - 1, j]);
                    if (a[j] >= a[j - 1])
                        break;
                    swap(j, j - 1);
                }
            }
        }
        else {
            function quick(lo: number, hi: number) {
                if (lo >= hi)
                    return;
                let p = lo;
                const pivot = a[hi];
                add(0, "Choose " + pivot + " as the pivot.", [hi]);
                for (let j = lo; j < hi; j++) {
                    comparisons++;
                    add(1, "Compare " + a[j] + " with pivot " + pivot + ".", [j, hi]);
                    if (a[j] <= pivot)
                        swap(p++, j);
                }
                swap(p, hi);
                add(2, "Pivot " + pivot + " is now at index " + p + ".", [p]);
                quick(lo, p - 1);
                quick(p + 1, hi);
            }
            quick(0, a.length - 1);
        }
        add(3, "The values are sorted.", a.map((_, i) => i));
    }
    else if (s.kind === "binary") {
        let lo = 0, hi = a.length - 1, found = -1;
        add(0, "Find " + s.target + " in the sorted array.", [lo, hi]);
        while (lo <= hi) {
            const mid = Math.floor((lo + hi) / 2);
            comparisons++;
            add(1, "Compare " + s.target + " with " + a[mid] + " at index " + mid + ".", [mid]);
            if (a[mid] === s.target) {
                found = mid;
                break;
            }
            if (a[mid] < s.target)
                lo = mid + 1;
            else
                hi = mid - 1;
            add(2, lo <= hi ? "Keep indices " + lo + " through " + hi + "." : "No candidates remain.", lo <= hi ? [lo, hi] : []);
        }
        add(3, found < 0 ? "Target not found." : "Found at index " + found + ".", found < 0 ? [] : [found], found);
    }
    else if ("edges" in s) {
        for (const [u, v, w] of s.edges)
            links.push([u, v, w]);
        const adjacent = Array.from({ length: s.size }, () => [] as [
            number,
            number
        ][]);
        for (const [u, v, w] of links) {
            adjacent[u].push([v, w]);
            adjacent[v].push([u, w]);
        }
        adjacent.forEach(list => list.sort((x, y) => x[0] - y[0]));
        const seen = new Set<number>();
        if (s.kind === "dijkstra") {
            distances.push(...Array<number | null>(s.size).fill(null));
            distances[s.start] = 0;
            writes++;
            add(0, "Set node " + s.start + " to zero. Other distances start at infinity.", [s.start]);
            while (true) {
                let u = -1;
                for (let i = 0; i < s.size; i++)
                    if (!seen.has(i) && distances[i] != null && (u < 0 || distances[i]! < distances[u]!))
                        u = i;
                if (u < 0)
                    break;
                seen.add(u);
                sequence.push(u);
                add(1, "Settle node " + u + " at distance " + distances[u] + ".", [u]);
                for (const [v, w] of adjacent[u])
                    if (!seen.has(v)) {
                        const d = distances[u]! + w;
                        comparisons++;
                        if (d < (distances[v] ?? Infinity)) {
                            distances[v] = d;
                            writes++;
                            add(2, "Via " + u + ", improve the distance to " + v + " to " + d + ".", [u, v]);
                        }
                        else
                            add(2, "The path via " + u + " costs " + d + " and does not improve " + v + ".", [u, v]);
                    }
            }
        }
        else {
            const visit = (u: number) => { sequence.push(u); add(1, "Visit node " + u + ".", [u]); };
            const discover = (u: number, v: number) => { comparisons++; if (seen.has(v))
                return false; seen.add(v); writes++; add(2, "Discover " + v + " from " + u + ".", [u, v]); return true; };
            seen.add(s.start);
            writes++;
            add(0, "Begin at node " + s.start + ".", [s.start]);
            if (s.kind === "bfs") {
                const queue = [s.start];
                while (queue.length) {
                    const u = queue.shift()!;
                    visit(u);
                    for (const [v] of adjacent[u])
                        if (discover(u, v))
                            queue.push(v);
                }
            }
            else {
                function dfs(u: number) { visit(u); for (const [v] of adjacent[u])
                    if (discover(u, v)) {
                        dfs(v);
                        add(3, "Return to " + u + ".", [u]);
                    } }
                dfs(s.start);
            }
        }
        add(3, "Reached " + seen.size + " of " + s.size + " nodes. Visit order: " + sequence.join(" → ") + ".");
    }
    else if (s.kind === "bst") {
        const children = new Map<number, number[]>();
        const nodes = [...a];
        a.length = 0;
        for (const n of nodes) {
            add(0, "Insert " + n + " starting at the root.");
            if (a.length) {
                let parent = a[0];
                while (true) {
                    const side = n < parent ? 0 : 1;
                    comparisons++;
                    add(1, n + (side ? " is greater than " : " is less than ") + parent + ". Go " + (side ? "right." : "left."), [parent]);
                    const pair = children.get(parent)!;
                    if (pair[side] === undefined) {
                        pair[side] = n;
                        links.push([parent, n]);
                        break;
                    }
                    parent = pair[side];
                }
            }
            a.push(n);
            children.set(n, []);
            writes++;
            add(2, "Place " + n + (a.length === 1 ? " at the root." : " as a leaf."), [n]);
        }
        const order = s.order;
        function walk(n: number | undefined) {
            if (n === undefined)
                return;
            const [left, right] = children.get(n)!;
            const visit = () => { sequence.push(n); add(3, "Visit " + n + ". Output: " + sequence.join(", "), [n]); };
            if (order === "preorder")
                visit();
            walk(left);
            if (order === "inorder")
                visit();
            walk(right);
            if (order === "postorder")
                visit();
        }
        if (order !== "insert")
            walk(a[0]);
        add(4, sequence.length ? "Traversal: " + sequence.join(" → ") : "All keys inserted.");
    }
    else if (s.kind === "process") {
        add(0, "Follow the stages in source order.");
        s.labels.forEach((label, i) => { sequence.push(i); add(1, label, [i]); });
        add(2, "Reached the final stage.", [s.labels.length - 1]);
    }
    else if (s.kind === "plot") {
        add(0, "Evaluate the curve from −" + s.range + " to " + s.range + ".");
        for (let i = 0; i <= 80; i++) {
            const x = s.range * (i / 40 - 1);
            const y = s.fn === "linear" ? s.a * x + s.b : s.fn === "quadratic" ? s.a * x * x + s.b * x + s.c : s.a * Math.sin(s.b * x) + s.c;
            a.push(y);
            add(1, "At x = " + Number(x.toFixed(3)) + ", y = " + Number(y.toFixed(3)) + ".", [i]);
        }
        add(2, "The plotted interval is complete.", [80]);
    }
    return frames;
}
