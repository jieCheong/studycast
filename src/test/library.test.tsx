import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { validate } from "@/library/validation";
import { UploadForm } from "@/library/Forms";
import SourceLibrary from "@/components/SourceLibrary";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "student" } }) }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("indexes separately, associates the stable source and generates from the selected version", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const generate = vi.fn();
  vi.spyOn(api, "courses").mockResolvedValue({
    courses: [{ id: "course", title: "Algorithms" }],
  });
  vi.spyOn(api, "sources").mockResolvedValue({
    sources: [
      {
        uploadId: "version",
        sourceId: "source",
        filename: "notes.pdf",
        version: 1,
        courseIds: ["course"],
        status: "ready",
        chunkCount: 3,
      },
    ],
  });
  const upload = vi
    .spyOn(api, "uploadFile")
    .mockResolvedValue({
      uploadId: "new",
      sourceId: "stable",
      status: "queued",
    });
  const associate = vi.spyOn(api, "associate").mockResolvedValue({});
  const courses = (await api.courses()).courses;
  const sources = (await api.sources()).sources;
  render(
    <QueryClientProvider client={client}>
      <UploadForm
        courses={courses}
        courseId="course"
        close={vi.fn()}
        done={vi.fn()}
      />
      <SourceLibrary
        sources={sources}
        courses={courses}
        onGenerate={generate}
        limited={false}
        refresh={vi.fn()}
        version={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const file = new File(["fixture"], "lecture.pdf", {
    type: "application/pdf",
  });
  fireEvent.change(screen.getByLabelText("Source file"), {
    target: { files: [file] },
  });
  fireEvent.click(screen.getByText("Add and index"));
  await waitFor(() =>
    expect(associate).toHaveBeenCalledWith("course", "stable", true),
  );
  expect(upload).toHaveBeenCalledOnce();
  expect(generate).not.toHaveBeenCalled();
  const button = await screen.findByText("Generate audio");
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(generate).toHaveBeenCalledWith(
    expect.objectContaining({ uploadId: "version" }),
  );
});

it("rejects empty, unsupported and oversized files", () => {
  expect(validate(new File([], "empty.pdf"))).toMatch(/non-empty/);
  expect(validate(new File(["x"], "x.exe"))).toMatch(/Unsupported/);
  expect(validate({ name: "large.pdf", size: 26 * 1024 ** 2 } as File)).toMatch(
    /25 MB/,
  );
});
