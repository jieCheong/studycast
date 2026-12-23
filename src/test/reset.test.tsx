import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";
import ResetPassword from "@/pages/ResetPassword";
import { api } from "@/lib/api";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

it.each(["#token=fixture", "?token=fixture"])("submits a reset from %s", async suffix => {
  window.history.replaceState(null, "", "/reset-password" + suffix);
  const reset = vi.spyOn(api, "resetPassword").mockResolvedValue({message:"Updated"});
  render(<BrowserRouter future={{v7_startTransition:true, v7_relativeSplatPath:true}}><ResetPassword /></BrowserRouter>);
  fireEvent.change(screen.getByLabelText("New Password"), {target:{value:"updated-fixture"}});
  fireEvent.click(screen.getByRole("button",{name:"Update Password"}));
  await waitFor(() => expect(window.location.pathname).toBe("/auth"));
  expect(reset).toHaveBeenCalledWith("fixture","updated-fixture");
  expect(window.location.href).not.toContain("token=");
});
