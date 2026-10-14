import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ImportView } from "@/features/imports/components/import-view";
import { ApiError } from "@/services/api-client";
import { fileToBase64, importService } from "@/services/import-service";
import type { Permission } from "@/types/auth";
import type { ImportPreview } from "@/types/data-import";

const state = {
  permissions: ["customers:create", "products:manage"] as Permission[],
  type: "customers",
};
const replace = vi.fn();

vi.mock("@/features/auth/session-provider", () => ({
  useSession: () => ({ can: (p: Permission) => state.permissions.includes(p) }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/import",
  useSearchParams: () => new URLSearchParams(`type=${state.type}`),
}));

const preview: ImportPreview = {
  id: "b1",
  kind: "CUSTOMERS",
  status: "PREVIEWED",
  filename: "list.csv",
  total_rows: 3,
  ready_rows: 1,
  duplicate_rows: 1,
  error_rows: 1,
  columns: [
    { header: "Name", field: "name" },
    { header: "Phone", field: "phone" },
    { header: "Balance", field: null },
  ],
  previously_imported_at: null,
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  rows: [
    { row: 2, status: "ready", values: { name: "Ravi Kumar", phone: "9876543210" }, errors: [], note: null },
    {
      row: 3, status: "duplicate", values: { name: "Asha" }, errors: [],
      note: "Already in PaviqBiz: Asha uses this phone number",
    },
    {
      row: 4, status: "error", values: { name: "X" }, note: null,
      errors: [{ field: "phone", message: "Enter a valid 10-digit mobile number" }],
    },
  ],
}; // prettier-ignore

beforeEach(() => {
  state.permissions = ["customers:create", "products:manage"];
  state.type = "customers";
  vi.spyOn(importService, "history").mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

function chooseFile(name = "list.csv", content = "Name\nRavi\n") {
  const input = screen.getByLabelText("Choose a file");
  fireEvent.change(input, { target: { files: [new File([content], name)] } });
}

describe("ImportView", () => {
  it("shows the column guide and the opening-balance note for customers", async () => {
    render(<ImportView />);
    expect(screen.getByRole("heading", { name: "Import customers" })).toBeInTheDocument();
    expect(screen.getByText(/Amounts customers owe you aren't imported/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check file" })).toBeDisabled();
  });

  it("previews rows with their problems, then imports only the ready ones", async () => {
    const previewSpy = vi.spyOn(importService, "preview").mockResolvedValue(preview);
    const commitSpy = vi.spyOn(importService, "commit").mockResolvedValue({
      id: "b1", kind: "CUSTOMERS", created_count: 1, skipped_duplicates: 1, skipped_errors: 1,
      committed_at: new Date().toISOString(),
    }); // prettier-ignore
    render(<ImportView />);

    chooseFile();
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    await screen.findByText("3. Review and import");
    expect(previewSpy).toHaveBeenCalledWith("customers", expect.any(File));
    // Rows that need fixing are shown first, with the reason.
    expect(screen.getByText("Phone: Enter a valid 10-digit mobile number")).toBeInTheDocument();
    expect(screen.getByText(/Not imported \(unknown column names\): Balance/)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Duplicate" }), { button: 0 });
    expect(
      await screen.findByText("Already in PaviqBiz: Asha uses this phone number"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Import 1 customer" }));
    fireEvent.click(await screen.findByRole("button", { name: "Import" }));
    await waitFor(() => expect(commitSpy).toHaveBeenCalledWith("b1"));
    expect(await screen.findByRole("heading", { name: "1 added" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View customers" })).toHaveAttribute(
      "href",
      "/customers",
    );
  });

  it("shows the server's file error and refuses files over 2 MB before uploading", async () => {
    vi.spyOn(importService, "preview").mockRejectedValue(
      new ApiError(422, "VALIDATION_ERROR", "Some fields are invalid", [
        { field: "file", message: "The file needs a column for: Name." },
      ]),
    );
    render(<ImportView />);
    chooseFile();
    fireEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file needs a column for: Name.",
    );

    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.csv");
    fireEvent.change(screen.getByLabelText("Choose a file"), { target: { files: [big] } });
    expect(screen.getByRole("alert")).toHaveTextContent("larger than 2 MB");
    expect(screen.getByRole("button", { name: "Check file" })).toBeDisabled();
  });

  it("offers only what the person may import", () => {
    state.permissions = ["customers:create"];
    state.type = "products";
    render(<ImportView />);
    expect(screen.getByRole("heading", { name: "Import customers" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Products" })).not.toBeInTheDocument();
  });

  it("explains when the person can't import anything", () => {
    state.permissions = [];
    render(<ImportView />);
    expect(screen.getByText(/don't have permission to import/)).toBeInTheDocument();
  });
});

describe("fileToBase64", () => {
  it("encodes bytes, including non-ASCII text", async () => {
    const encoded = await fileToBase64(new Blob(["नाम,Phone"]));
    expect(new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)))).toBe(
      "नाम,Phone",
    );
  });
});
