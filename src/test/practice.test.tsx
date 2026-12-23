import { afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as api from "@/lib/api";
import Practice from "@/practice/Practice";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <MemoryRouter
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <QueryClientProvider client={client}>
        <Practice user="student" course="fixture" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const summary = {
  attempts: 0,
  correct: 0,
  priorities: [
    {
      id: "arrays",
      label: "Arrays",
      attempts: 0,
      correct: 0,
      due: null,
      mastery: null,
      blocked: [],
      difficulty: "easy",
      reason: "New concept",
    },
  ],
};
it("does not display initial BKT priors as measured results", async () => {
  vi.spyOn(api, "request").mockResolvedValue(summary);
  mount();
  fireEvent.click(await screen.findByText("Analytics"));
  expect(screen.getByText("No answers yet")).toBeVisible();
  expect(screen.getByText("Not estimated")).toBeVisible();
  expect(screen.queryByText(/20%/)).toBeNull();
});
it("resumes a version and keeps the learner answer on grading failure", async () => {
  const request = vi
    .spyOn(api, "request")
    .mockResolvedValueOnce({
      ...summary,
      active: {
        id: "q1",
        kind: "short",
        prompt: "Describe arrays.",
        version: 2,
        difficulty: "easy",
      },
    })
    .mockRejectedValueOnce(Error("Please retry"));
  mount();
  const answer = await screen.findByLabelText("Your answer");
  fireEvent.change(answer, { target: { value: "Ordered items" } });
  fireEvent.click(screen.getByText("Check answer"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Please retry");
  expect(answer).toHaveValue("Ordered items");
  expect(request).toHaveBeenCalledWith(
    "/api/courses/fixture/practice/q1/attempts",
    expect.objectContaining({ method: "POST" }),
  );
});
