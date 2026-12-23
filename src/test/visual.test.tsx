import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Canvas from "@/visual/Canvas";
const citation = { quote: "Merge sort divides and merges.", filename: "Sorting", version: 1, sourceId: "source", chunkId: "chunk", uploadId: "upload" };
function mount() {
    const follow = vi.fn();
    render(<Canvas initial={{ version: 1, kind: "merge", values: [3, 1, 2] }} citation={citation} busy={false} follow={follow} close={vi.fn()}/>);
    return follow;
}
afterEach(() => { cleanup(); vi.useRealTimers(); });
it("selects a deterministic step and sends the configuration instead of client frames", () => {
    const follow = mount();
    fireEvent.click(screen.getByLabelText("Next step"));
    fireEvent.click(screen.getByText("Explain this step"));
    expect(follow).toHaveBeenCalledWith({ intent: "explain", step: 1, input: { kind: "merge", version: 1, values: [3, 1, 2] } });
});
it("keeps invalid edits out of playback and resets after valid edits", () => {
    const follow = mount();
    fireEvent.click(screen.getByText("Edit inputs"));
    const field = screen.getByLabelText("values");
    fireEvent.change(field, { target: { value: "1,1000" } });
    fireEvent.click(screen.getByText("Apply inputs"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "8,3,0" } });
    fireEvent.click(screen.getByText("Apply inputs"));
    fireEvent.click(screen.getByText("Show a different example"));
    expect(follow).toHaveBeenCalledWith({ intent: "example", step: 0, input: { kind: "merge", version: 1, values: [8, 3, 0] } });
});
it("cancels the simulation timer when paused or closed", () => {
    vi.useFakeTimers();
    mount();
    const timeline = screen.getByLabelText("Timeline");
    fireEvent.click(screen.getByLabelText("Play simulation"));
    fireEvent.click(screen.getByLabelText("Pause simulation"));
    vi.advanceTimersByTime(4000);
    expect(timeline).toHaveValue("0");
    fireEvent.click(screen.getByLabelText("Play simulation"));
    cleanup();
    vi.advanceTimersByTime(4000);
    expect(timeline.isConnected).toBe(false);
});
