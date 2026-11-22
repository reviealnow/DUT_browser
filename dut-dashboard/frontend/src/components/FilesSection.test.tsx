// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FilesList } from "../api/rest";

/**
 * The Filename column in Shared Files is cut to a width the user drags at its
 * header divider, as in Finder's list view. A long name used to push Size,
 * Uploader, SHA-256 and the row actions off the card.
 */

const getFiles = vi.fn();

vi.mock("../api/rest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/rest")>()),
  getFiles: (...args: unknown[]) => getFiles(...args),
}));

const { default: FilesSection } = await import("./FilesSection");

const LONG = "BFID0928_Rack_Information_with_a_very_long_descriptive_name.pdf";

const LISTING: FilesList = {
  files: [{ id: 1, filename: LONG, size: 4_200_000, uploader: "nelson", uploaded_at: "2026-11-03T09:48:00", sha256: "5472d7590716" }],
  stats: { total: 1, total_size: 4_200_000, contributors: 1, this_week: 1, uploads_per_day: [], files_by_type: [], top_uploaders: [] },
  total: 1,
};

async function nameCell() {
  render(<FilesSection query="" />);
  return (await screen.findByTitle(LONG)) as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  getFiles.mockResolvedValue(LISTING);
});

afterEach(() => {
  cleanup();
  getFiles.mockReset();
});

describe("the Shared Files Filename column", () => {
  it("cuts the name to the default width and keeps the full name on hover", async () => {
    const name = await nameCell();
    expect(name.textContent).toBe(LONG);
    expect(name.style.width).toBe("220px");
  });

  it("resizes when the header divider is dragged, and remembers it", async () => {
    const name = await nameCell();
    const divider = screen.getByRole("separator", { name: "Resize Filename column" });
    divider.setPointerCapture = () => {};

    fireEvent.pointerDown(divider, { clientX: 300, pointerId: 1 });
    fireEvent.pointerMove(divider, { clientX: 400, pointerId: 1 });
    fireEvent.pointerUp(divider, { clientX: 400, pointerId: 1 });

    expect(name.style.width).toBe("320px");
    expect(localStorage.getItem("dut.files.nameWidth.v1")).toBe("320");
  });

  it("nudges with the arrow keys, clamps, and resets on double-click", async () => {
    const name = await nameCell();
    const divider = screen.getByRole("separator", { name: "Resize Filename column" });

    fireEvent.keyDown(divider, { key: "ArrowLeft" });
    expect(name.style.width).toBe("204px");

    for (let i = 0; i < 20; i++) fireEvent.keyDown(divider, { key: "ArrowLeft" });
    expect(name.style.width).toBe("80px");

    fireEvent.doubleClick(divider);
    expect(name.style.width).toBe("220px");
    expect(localStorage.getItem("dut.files.nameWidth.v1")).toBe("220");
  });

  it("saves a keyboard nudge, and jumps to the limits with Home and End", async () => {
    const name = await nameCell();
    const divider = screen.getByRole("separator", { name: "Resize Filename column" });

    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(name.style.width).toBe("236px");
    expect(localStorage.getItem("dut.files.nameWidth.v1")).toBe("236");

    fireEvent.keyDown(divider, { key: "End" });
    expect(name.style.width).toBe("640px");
    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(name.style.width).toBe("640px"); // the upper clamp
    fireEvent.keyDown(divider, { key: "Home" });
    expect(name.style.width).toBe("80px");
    expect(localStorage.getItem("dut.files.nameWidth.v1")).toBe("80");
  });

  it("does not start a drag on a right-click", async () => {
    const name = await nameCell();
    const divider = screen.getByRole("separator", { name: "Resize Filename column" });
    divider.setPointerCapture = () => {};

    fireEvent.pointerDown(divider, { clientX: 300, pointerId: 1, button: 2 });
    fireEvent.pointerMove(divider, { clientX: 400, pointerId: 1 });
    fireEvent.pointerUp(divider, { clientX: 400, pointerId: 1 });

    expect(name.style.width).toBe("220px");
    expect(localStorage.getItem("dut.files.nameWidth.v1")).toBeNull();
  });

  it("puts the width back when the system cancels a drag", async () => {
    const name = await nameCell();
    const divider = screen.getByRole("separator", { name: "Resize Filename column" });
    divider.setPointerCapture = () => {};

    fireEvent.pointerDown(divider, { clientX: 300, pointerId: 1 });
    fireEvent.pointerMove(divider, { clientX: 400, pointerId: 1 });
    expect(name.style.width).toBe("320px");
    fireEvent.pointerCancel(divider, { pointerId: 1 });

    expect(name.style.width).toBe("220px");
    expect(localStorage.getItem("dut.files.nameWidth.v1")).toBeNull();
  });

  it("starts from a saved width, clamped, and survives a storage that throws", async () => {
    localStorage.setItem("dut.files.nameWidth.v1", "9999");
    expect((await nameCell()).style.width).toBe("640px");
    cleanup();

    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      const name = await nameCell();
      expect(name.style.width).toBe("220px");
      fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Filename column" }), { key: "ArrowRight" });
      expect(name.style.width).toBe("236px");
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

describe("the Shared Files list after changes made elsewhere (#240)", () => {
  const EMPTY: FilesList = { ...LISTING, files: [], total: 0, stats: { ...LISTING.stats, total: 0 } };

  async function listed() {
    render(<FilesSection query="" />);
    await screen.findByTitle(LONG);
    expect(getFiles).toHaveBeenCalledTimes(1);
  }

  it("refetches when the window regains focus, and drops a file deleted in another window", async () => {
    await listed();
    getFiles.mockResolvedValue(EMPTY);

    fireEvent.focus(window);

    await waitFor(() => expect(screen.queryByTitle(LONG)).toBeNull());
    expect(getFiles).toHaveBeenCalledTimes(2);
  });

  it("refetches when the tab becomes visible again", async () => {
    await listed();
    getFiles.mockResolvedValue(EMPTY);

    fireEvent(document, new Event("visibilitychange"));

    await waitFor(() => expect(screen.queryByTitle(LONG)).toBeNull());
  });

  it("keeps the rows when a background refresh fails", async () => {
    await listed();
    getFiles.mockRejectedValue(new Error("offline"));

    fireEvent.focus(window);

    await waitFor(() => expect(getFiles).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(screen.getByTitle(LONG)).toBeTruthy();
    expect(screen.queryByText("Could not load files")).toBeNull();
  });

  it("sends one request when focus and visibilitychange fire for the same return", async () => {
    await listed();
    let resolve: (v: FilesList) => void = () => {};
    getFiles.mockReturnValue(new Promise<FilesList>((r) => (resolve = r)));

    fireEvent.focus(window);
    fireEvent(document, new Event("visibilitychange"));
    expect(getFiles).toHaveBeenCalledTimes(2);

    resolve(EMPTY);
    await waitFor(() => expect(screen.queryByTitle(LONG)).toBeNull());
  });

  it("drops a refresh that lands after the search changed", async () => {
    const view = render(<FilesSection query="" />);
    await screen.findByTitle(LONG);
    let resolve: (v: FilesList) => void = () => {};
    getFiles.mockReturnValueOnce(new Promise<FilesList>((r) => (resolve = r)));
    fireEvent.focus(window);

    getFiles.mockResolvedValue(EMPTY);
    view.rerender(<FilesSection query="no-such-file" />);
    await waitFor(() => expect(getFiles).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByTitle(LONG)).toBeNull());

    resolve(LISTING); // the old query's answer, arriving late
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTitle(LONG)).toBeNull();
  });

  it("drops a refresh that lands after Load more appended a page (review of #241)", async () => {
    const SECOND = "b.pcap";
    const second = { ...LISTING.files[0], id: 2, filename: SECOND };
    getFiles.mockResolvedValue({ ...LISTING, total: 2 });
    render(<FilesSection query="" />);
    await screen.findByTitle(LONG);

    let resolve: (v: FilesList) => void = () => {};
    getFiles.mockReturnValueOnce(new Promise<FilesList>((r) => (resolve = r)));
    fireEvent.focus(window);

    getFiles.mockResolvedValueOnce({ ...LISTING, files: [second], total: 2 });
    fireEvent.click(screen.getByRole("button", { name: /Load more/ }));
    await screen.findByTitle(SECOND);

    resolve({ ...LISTING, total: 2 }); // page 1 only, asked for before Load more
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTitle(SECOND)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Load more/ })).toBeNull();
  });

  it("drops a refresh that went out while Load more was in flight (review of #242)", async () => {
    const SECOND = "b.pcap";
    const second = { ...LISTING.files[0], id: 2, filename: SECOND };
    getFiles.mockResolvedValue({ ...LISTING, total: 2 });
    render(<FilesSection query="" />);
    await screen.findByTitle(LONG);

    let resolveMore: (v: FilesList) => void = () => {};
    getFiles.mockReturnValueOnce(new Promise<FilesList>((r) => (resolveMore = r)));
    fireEvent.click(screen.getByRole("button", { name: /Load more/ }));

    let resolveRefresh: (v: FilesList) => void = () => {};
    getFiles.mockReturnValueOnce(new Promise<FilesList>((r) => (resolveRefresh = r)));
    fireEvent.focus(window); // asks for the row count from before Load more

    resolveMore({ ...LISTING, files: [second], total: 2 });
    await screen.findByTitle(SECOND);

    resolveRefresh({ ...LISTING, total: 2 }); // page 1 only
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTitle(SECOND)).toBeTruthy();
  });

  it("treats a refresh after a failed first load as a retry", async () => {
    getFiles.mockRejectedValueOnce(new Error("offline"));
    render(<FilesSection query="" />);
    await screen.findByText("Could not load files");

    fireEvent.focus(window);

    expect(await screen.findByTitle(LONG)).toBeTruthy();
    expect(screen.queryByText("Could not load files")).toBeNull();
  });
});
