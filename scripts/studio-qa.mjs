// Serve only built assets and in-memory fixtures. No requests are forwarded.
import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const origin = "http://127.0.0.1:4189";
const browser = await chromium.launch({
  channel: process.env.QA_BROWSER || "chrome",
  args: ["--disable-background-networking"],
});
try {
  for (const width of [1366, 390, 820]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 920 },
      serviceWorkers: "block",
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const courses = [
      "Earth Science",
      "Cognitive Psychology",
      "Linear Algebra",
    ].map((title, i) => ({ id: String(i + 1), title }));
    const sources = [
      "Plate Tectonics.pdf",
      "Coastal Landforms.pptx",
      "Memory and Recall.docx",
      "Vector Spaces.pdf",
    ].map((filename, i) => ({
      uploadId: "u" + i,
      sourceId: "s" + i,
      filename,
      courseIds: [String(Math.max(i, 1))],
      createdAt: "2026-01-12",
      version: 1,
      status: i === 1 ? "indexing" : "ready",
      stage: "embedding",
      progress: 45,
    }));
    const lesson = {
      jobId: "j1",
      uploadId: "u0",
      filename: "Plate Tectonics.pdf",
      createdAt: "2026-01-13",
      audioUrl: "/tectonics.wav",
      status: "complete",
      transcript:
        "Look at a mountain range and you're looking at a record of motion. Earth's outer shell is broken into enormous plates. They move only a few centimeters a year, about as fast as your fingernails grow. When two continental plates meet, neither sinks easily. Instead, rock folds and thickens, lifting the surface. That's how the Himalayas began, and why they're still rising today.",
    };
    const conversations = [],
      turns = [];
    let requests = 0;
    let graphUpdates = 0;
    let activeQuestion, grade;
    const conceptNames = [
      "Plate tectonics",
      "Continental drift",
      "Plate boundaries",
      "Convergence",
      "Subduction",
      "Mountain building",
    ];
    const nextReview = Date.now() + 86400000;
    let finished = false;
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        p = url.pathname;
      if (url.origin !== origin) {
        errors.push("Non-fixture request blocked");
        return route.abort();
      }
      if (p.startsWith("/api/")) {
        const json = (data) => route.fulfill({ json: data });
        const practice = "/api/courses/1/practice";
        if (p === practice) {
          const priorities = conceptNames.map((label, i) => ({
            id: String(i),
            label,
            difficulty: grade && i === 0 ? "medium" : "easy",
            attempts: i === 0 && grade ? 1 : 0,
            correct: i === 0 && grade ? 1 : 0,
            streak: i === 0 && grade ? 1 : 0,
            mastery: i === 0 && grade ? grade.mastery : null,
            due: i === 0 && grade ? nextReview : null,
            blocked: i ? ["0"] : [],
            reason: grade && i === 0 ? "Extra practice" : "New concept",
          }));
          return json({
            attempts: grade ? 1 : 0,
            correct: grade ? 1 : 0,
            priorities,
            active: activeQuestion,
            canTrace: false,
            canChoose: true,
          });
        }
        if (p === practice + "/questions") {
          activeQuestion = {
            id: "first",
            conceptId: "0",
            kind: "mcq",
            version: 1,
            difficulty: "easy",
            prompt:
              "Which term fills the blank in this passage?\n“_____ describes the motion of Earth's outer shell as a collection of moving plates.”",
            options: ["Subduction", "Plate tectonics"],
          };
          return json(activeQuestion);
        }
        if (p === practice + "/first/attempts") {
          expect(req.postDataJSON().answer).toBe("Plate tectonics");
          grade = {
            correct: true,
            response: "Plate tectonics",
            answer: "Plate tectonics",
            mastery: 0.57647,
            due: nextReview,
            method: "exact",
            citation: {
              filename: "Offline fixture · Earth Science",
              version: 1,
              quote:
                "Plate tectonics describes the motion of Earth's outer shell as a collection of moving plates.",
            },
          };
          activeQuestion = undefined;
          return json(grade);
        }
        if (p === "/api/courses/1/graph") {
          if (req.method() === "POST") graphUpdates++;
          if (!graphUpdates)
            return json({ pending: 1, total: 1, nodes: [], edges: [] });
          const labels = [
            "Plate tectonics",
            "Continental drift",
            "Plate boundaries",
            "Convergence",
            "Subduction",
            "Mountain building",
          ];
          const citation = {
            filename: sources[0].filename,
            sourceId: "s0",
            uploadId: "u0",
            version: 1,
            chunkId: "chunk",
            quote:
              "When two continental plates meet, neither sinks easily. Instead, rock folds and thickens, lifting the surface.",
          };
          const nodes = labels.map((label, i) => ({
            id: String(i),
            label,
            mastery: i === 0 && grade ? grade.mastery : null,
            citations: [
              {
                ...citation,
                quote:
                  i === 3
                    ? "Convergence brings two plates together. When both are continental, rock folds and thickens."
                    : label + " · Offline browser fixture.",
              },
            ],
          }));
          const edges = [
            [0, 1],
            [0, 2],
            [1, 2],
            [2, 3],
            [2, 4],
            [3, 5],
          ].map(([from, to], i) => ({
            from: String(from),
            to: String(to),
            kind: i === 2 ? "related" : "prerequisite",
            citations: [citation],
          }));
          return json({ pending: 0, total: 1, nodes, edges });
        }
        const root = "/api/courses/1/conversations";
        if (p === root) {
          if (req.method() === "GET") return json({ conversations });
          const c = { id: "first", title: req.postDataJSON().title };
          conversations.push(c);
          return json(c);
        }
        if (p === root + "/first") return json({ turns });
        if (p.endsWith("/segments"))
          return json({
            audio: (await readFile("dist/tectonics.wav")).toString("base64"),
          });
        if (p === root + "/first/turns") {
          const { question, sourceIds } = req.postDataJSON();
          if (!question.includes("merge")) expect(sourceIds).toEqual(["s0"]);
          const block = {
            type: "text",
            text: "When continental plates collide, rock folds and thickens. This lifts the surface, forming mountains such as the Himalayas.",
            citation: {
              filename: sources[0].filename,
              sourceId: "s0",
              uploadId: "u0",
              version: 1,
              chunkId: "chunk",
              quote: "Instead, rock folds and thickens, lifting the surface.",
            },
          };
          const turn = {
            id: "turn",
            question,
            sourceIds,
            answer: { kind: "grounded", blocks: [block] },
          };
          if (question.includes("merge")) {
            turn.id = "merge-demo";
            block.text =
              "Offline demo · Merge sort divides a sequence, then merges sorted halves.";
            block.citation = {
              ...block.citation,
              filename: "Offline demo · Sorting",
              quote:
                "Merge sort divides a sequence, then merges sorted halves.",
            };
            turn.answer.visual = {
              version: 1,
              kind: "merge",
              values: [38, 12, 54, 21, 72, 46, 29, 63],
            };
          }
          if (question.startsWith("Why does")) turn.id = "followup";
          turns.push(turn);
          return route.fulfill({
            contentType: "application/x-ndjson",
            body: [
              { type: "stage", stage: "Searching" },
              { type: "delta", block },
              { type: "done", turn },
            ]
              .map((x) => JSON.stringify(x) + "\n")
              .join(""),
          });
        }
        if (p === "/api/courses" && req.method() === "POST") {
          const c = { id: "4", title: req.postDataJSON().title };
          courses.push(c);
          return json(c);
        }
        if (p === "/api/jobs") {
          requests++;
          return json({ jobId: "j2", status: "queued" });
        }
        if (p === "/api/jobs/j2/status" && !finished)
          return json({
            jobId: "j2",
            status: "processing",
            stage: "generating-audio",
            progress: 72,
          });
        if (p === "/api/jobs/j2/status")
          return json({ ...lesson, jobId: "j2" });
        if (p === "/api/upload") return json({ ...sources[0], reused: true });
        if (p === "/api/courses/1/sources/s0")
          return route.fulfill({ status: 204 });
        const data = {
          "/api/me": { userId: "fixture" },
          "/api/courses": { courses },
          "/api/sources": { sources },
          "/api/history": {
            history: finished ? [{ ...lesson, jobId: "j2" }, lesson] : [lesson],
          },
          "/api/profile": { freeLimit: 5, generationCount: 1 },
          "/api/jobs/j1/status": lesson,
        }[p];
        if (!data) {
          errors.push(p);
          return route.abort();
        }
        return json(data);
      }
      const file = /^\/[\w/-]+\.(js|css|svg|webp|wav)$/.test(p)
        ? p
        : "/index.html";
      const body = await readFile("dist" + file);
      // Media elements request partial content when seeking.
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers().range ?? "");
      if (file.endsWith(".wav") && range) {
        const start = Number(range[1]);
        const end = Math.min(
          Number(range[2] || body.length - 1),
          body.length - 1,
        );
        if (start > end) return route.fulfill({ status: 416 });
        return route.fulfill({
          status: 206,
          body: body.subarray(start, end + 1),
          contentType: "audio/wav",
          headers: {
            "accept-ranges": "bytes",
            "content-length": String(end - start + 1),
            "content-range": "bytes " + start + "-" + end + "/" + body.length,
          },
        });
      }
      return route.fulfill({
        body,
        headers: { "content-length": String(body.length) },
        contentType:
          {
            js: "text/javascript",
            svg: "image/svg+xml",
            css: "text/css",
            webp: "image/webp",
            wav: "audio/wav",
          }[file.split(".").pop()] || "text/html",
      });
    });
    const snap = async (name) => {
      await page.mouse.move(1, 1);
      await page.waitForTimeout(750);
      await page.screenshot({
        path: "test-results/" + name + "-" + width + ".png",
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    };
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.goto(origin);
    await page.locator(".wave i").first().waitFor();
    await snap("landing");
    await click("Play");
    await page.getByLabel("Pause").waitFor();
    await click("Pause");
    await page.evaluate(() => {
      localStorage.setItem(
        "authUser",
        JSON.stringify({ id: "fixture", email: "student@example.test" }),
      );
      localStorage.setItem("authToken", "fixture");
      localStorage.setItem("fixture.time.j1", "8");
    });
    await page.goto(origin + "/dashboard");
    await page.locator(".courseTile").first().waitFor();
    await snap("library");
    await page.locator(".courseTile").first().click();
    await page.getByText("Generate audio").waitFor();
    await snap("course");
    await click("Graph");
    await click("Build graph");
    await page.locator(".concept").filter({ hasText: "Convergence" }).click();
    expect(await page.locator(".concept.prior").count()).toBe(2);
    await page.evaluate(() => window.scrollTo(0, 0));
    await snap("knowledge");
    await page.getByText("Audio from these sources").waitFor();
    expect(graphUpdates).toBe(1);
    await click("Zoom in");
    await expect(page.locator(".mapPlane")).toHaveCSS("transform", /^matrix/);
    const port = page.locator(".mapPort");
    const rect = await port.boundingBox();
    await page.mouse.move(rect.x + 15, rect.y + 65);
    await page.mouse.down();
    await page.mouse.move(rect.x + 15, rect.y + 10, { steps: 6 });
    await page.mouse.up();
    expect(
      await port.evaluate((el) => el.scrollTop + el.scrollLeft),
    ).toBeGreaterThan(0);
    await click("Reset graph view");
    await page.getByLabel("Search concepts").fill("subduction");
    await page.getByRole("heading", { name: "Subduction" }).waitFor();
    await page.getByLabel("Connection type").selectOption("related");
    await page.getByLabel("Graph source").selectOption("u0");
    expect(await page.locator(".concept.prior").count()).toBe(0);
    await click("Visualize");
    await expect(page.getByLabel("Question", { exact: true })).toHaveValue(
      /Visualize Subduction/,
    );
    await click("Graph");
    await click("Practice");
    await click("Start practice");
    await page.getByRole("radio", { name: /Plate tectonics/ }).waitFor();
    await page.reload();
    await page.getByRole("radio", { name: /Plate tectonics/ }).check();
    await snap("practice");
    await click("Check answer");
    await page.getByText("Deterministic grading").waitFor();
    await click("Analytics");
    await page.getByText("1 correct out of 1").waitFor();
    await snap("analytics");
    await click("Graph");
    await page.getByText(/Estimated mastery · 58%/).waitFor();
    await click("Ask tutor");
    await expect(page.getByLabel("Question", { exact: true })).toHaveValue(
      /Explain Plate tectonics/,
    );
    await click("Sources");
    await click("Tutor");
    await page.getByText(/All ready sources/).click();
    await page.getByRole("checkbox").check();
    await page.getByText("1 selected").click();
    await page
      .getByLabel("Question", { exact: true })
      .fill("How did the Himalayas form?");
    await click("Send question");
    await page.getByRole("button", { name: /Citation 1/ }).click();
    await page.getByText(/Instead, rock folds/).waitFor();
    await page.keyboard.press("Escape");
    await page.reload();
    await page.getByRole("button", { name: /Citation 1/ }).waitFor();
    await snap("tutor");
    await click("Listen");
    await page.getByText("Pause and ask").waitFor();
    const media = page.getByRole("dialog").locator("audio");
    await media.evaluate((a) => (a.currentTime = 5));
    await click("Pause and ask");
    const position = await media.evaluate((a) => a.currentTime);
    await page.getByLabel("Lesson question").fill("Why does the surface rise?");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Ask tutor" })
      .click();
    await page
      .getByRole("dialog")
      .locator("details")
      .first()
      .getByText("Plate Tectonics.pdf", { exact: true })
      .waitFor();
    await snap("lesson");
    await click("Resume lesson");
    await expect
      .poll(() => media.evaluate((a) => a.currentTime))
      .toBeGreaterThan(position);
    await page.keyboard.press("Escape");
    await page
      .getByLabel("Question", { exact: true })
      .fill("Visualize merge sort");
    await click("Send question");
    await page.getByRole("button", { name: "Open visualization" }).waitFor();
    await page
      .getByRole("button", { name: "Listen", exact: true })
      .last()
      .click();
    await page.getByText("Pause and ask").waitFor();
    await page.getByRole("dialog").locator(".bars").waitFor();
    await snap("narrated");
    await page.keyboard.press("Escape");
    await click("Open visualization");
    await click("Next step");
    await click("Play simulation");
    await click("Pause simulation");
    await page.getByLabel("Simulation speed").selectOption("2");
    await page.getByLabel("Timeline").press("End");
    await click("Reset");
    for (let n = 0; n < 5; n++) await click("Next step");
    await snap("merge");
    await page.getByText("Edit inputs").click();
    await page.getByLabel("values", { exact: true }).fill("3,2,1");
    await click("Apply inputs");
    await page.getByLabel("Timeline").press("End");
    expect(await page.locator(".bars strong").allTextContents()).toEqual([
      "1",
      "2",
      "3",
    ]);
    await page.keyboard.press("Escape");
    await page.reload();
    await click("Open visualization");
    await page.locator(".bars").waitFor();
    await page.keyboard.press("Escape");
    await click("Sources");
    await click("Add source");
    await page.getByLabel("Source file").setInputFiles({
      name: "notes.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("fixture"),
    });
    await click("Add and index");
    await page.getByText(/Already in/).waitFor();
    await click("Generate audio");
    await click("Create audio");
    await page.getByText(/generating audio 72%/i).waitFor();
    await page.reload();
    await page.getByText(/generating audio 72%/i).waitFor();
    finished = true;
    await page.getByText(/Audio ready/).click();
    await page.getByText("Transcript").waitFor();
    await snap("studio");
    await page.getByLabel("Seek").press("ArrowRight");
    await click("Forward 10 seconds");
    await expect
      .poll(() => page.locator("audio").evaluate((a) => a.currentTime))
      .toBeGreaterThanOrEqual(10);
    if (await page.getByLabel("Play", { exact: true }).count())
      await click("Play");
    await page.getByLabel("Pause").waitFor();
    await page.getByLabel("Playback speed").selectOption("1.5");
    await page.goBack();
    await page.locator(".dock").waitFor();
    await page.getByLabel("Pause").waitFor();
    expect(await page.locator("audio").evaluate((a) => a.playbackRate)).toBe(
      1.5,
    );
    await click("Toggle navigation");
    if (width > 800) await click("Toggle navigation");
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await page.getByText("+ New course").click();
    await page.getByLabel("Course name").fill("Biology");
    await click("Create course");
    await page.getByRole("heading", { name: "Biology" }).waitFor();
    await click("Dark mode");
    await snap("dark");
    await page.evaluate(() => localStorage.removeItem("theme"));
    await page.goto(origin + "/demo/visuals");
    await page.getByText(/StudyCast · Offline demo/).waitFor();
    for (const name of [
      "Dijkstra’s shortest paths",
      "Binary search tree",
      "Function plot",
      "Process diagram",
      "Bubble sort",
      "Insertion sort",
      "Quick sort",
      "Binary search",
      "Breadth-first search",
      "Depth-first search",
    ]) {
      await click(name);
      await page.getByLabel("Timeline").press("End");
      if (name === "Dijkstra’s shortest paths") await snap("graph");
      if (name === "Function plot") await snap("plot");
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
    }
    expect(requests).toBe(1);
    expect(errors).toEqual([]);
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser.close();
}
