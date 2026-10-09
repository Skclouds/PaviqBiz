import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PaginationControls } from "@/components/common/pagination-controls";

describe("PaginationControls", () => {
  it("summarises the range and pages", () => {
    const onPageChange = vi.fn();
    render(
      <PaginationControls
        pagination={{ page: 2, page_size: 20, total: 45, total_pages: 3 }}
        onPageChange={onPageChange}
        itemLabel="customers"
      />,
    );

    expect(screen.getByRole("navigation")).toHaveTextContent("Showing 21–40 of 45 customers");
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(onPageChange.mock.calls).toEqual([[3], [1]]);
  });

  it("shows no buttons for a single page and nothing when empty", () => {
    const { rerender } = render(
      <PaginationControls
        pagination={{ page: 1, page_size: 20, total: 5, total_pages: 1 }}
        onPageChange={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull(); // single page: no buttons

    rerender(
      <PaginationControls
        pagination={{ page: 1, page_size: 20, total: 0, total_pages: 0 }}
        onPageChange={vi.fn()}
      />,
    );
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
