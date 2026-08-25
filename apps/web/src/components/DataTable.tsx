import { useEffect, useState } from "react";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, X, SlidersHorizontal, Bookmark, Save, Trash2, Check } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface DataTableProps<T> {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  onRowClick?: (row: T) => void;
  searchPlaceholder?: string;
  loading?: boolean;
  pageSize?: number;
  toolbar?: React.ReactNode;
  emptyMessage?: string;
  enableSelection?: boolean;
  /** Rendered in a bar when rows are selected. */
  bulkActions?: (rows: T[], clear: () => void) => React.ReactNode;
  /** When set, enables per-user column customization + saved views, persisted to localStorage under this key. */
  tableKey?: string;
}

type SavedView = { name: string; sorting: SortingState; visibility: VisibilityState; search: string };

function load<V>(key: string, fallback: V): V {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as V) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}
function columnLabel<T>(col: { id: string; columnDef: ColumnDef<T, unknown> }) {
  const h = col.columnDef.header;
  return typeof h === "string" && h ? h : col.id;
}

export function DataTable<T>({
  columns,
  data,
  onRowClick,
  searchPlaceholder = "Search…",
  loading,
  pageSize = 15,
  toolbar,
  emptyMessage = "No results.",
  enableSelection,
  bulkActions,
  tableKey,
}: DataTableProps<T>) {
  const stateKey = tableKey ? `dt:state:${tableKey}` : "";
  const viewsKey = tableKey ? `dt:views:${tableKey}` : "";

  const [sorting, setSorting] = useState<SortingState>(() => (stateKey ? load(stateKey, { sorting: [] as SortingState }).sorting ?? [] : []));
  const [globalFilter, setGlobalFilter] = useState("");
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => (stateKey ? load(stateKey, { visibility: {} as VisibilityState }).visibility ?? {} : {}));
  const [views, setViews] = useState<SavedView[]>(() => (viewsKey ? load(viewsKey, [] as SavedView[]) : []));

  // Persist sort + column visibility as the working state for this table.
  useEffect(() => {
    if (stateKey) save(stateKey, { sorting, visibility: columnVisibility });
  }, [stateKey, sorting, columnVisibility]);

  const selectCol: ColumnDef<T, unknown> = {
    id: "__select",
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && "indeterminate")}
        onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
        aria-label="Select all"
      />
    ),
    cell: ({ row }) => (
      <div onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} aria-label="Select row" />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  };

  const table = useReactTable({
    data,
    columns: enableSelection ? [selectCol, ...columns] : columns,
    state: { sorting, globalFilter, rowSelection, columnVisibility },
    enableRowSelection: enableSelection,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const visibleCount = table.getVisibleLeafColumns().length;

  const applyView = (v: SavedView) => { setSorting(v.sorting); setColumnVisibility(v.visibility); setGlobalFilter(v.search); };
  const saveCurrentView = () => {
    const name = window.prompt("Name this view")?.trim();
    if (!name) return;
    const next = [...views.filter((v) => v.name !== name), { name, sorting, visibility: columnVisibility, search: globalFilter }];
    setViews(next); save(viewsKey, next);
  };
  const deleteView = (name: string) => { const next = views.filter((v) => v.name !== name); setViews(next); save(viewsKey, next); };

  const hideableCols = table.getAllLeafColumns().filter((c) => c.getCanHide() && c.id !== "__select");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={globalFilter} onChange={(e) => setGlobalFilter(e.target.value)} placeholder={searchPlaceholder} className="pl-8" />
        </div>
        {toolbar}
        {tableKey && (
          <div className="ml-auto flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm"><Bookmark className="h-4 w-4" /> Views</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Saved views</DropdownMenuLabel>
                {views.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">No saved views yet.</div>}
                {views.map((v) => (
                  <DropdownMenuItem key={v.name} onSelect={() => applyView(v)} className="justify-between">
                    <span className="truncate">{v.name}</span>
                    <button onClick={(e) => { e.stopPropagation(); deleteView(v.name); }} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); saveCurrentView(); }}><Save className="h-4 w-4" /> Save current view…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm"><SlidersHorizontal className="h-4 w-4" /> Columns</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Toggle columns</DropdownMenuLabel>
                {hideableCols.map((c) => (
                  <DropdownMenuItem key={c.id} onSelect={(e) => { e.preventDefault(); c.toggleVisibility(!c.getIsVisible()); }} className="justify-between">
                    <span>{columnLabel(c)}</span>
                    {c.getIsVisible() && <Check className="h-4 w-4 text-primary" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {enableSelection && bulkActions && selectedRows.length > 0 && (
        <div className="flex items-center gap-3 rounded-lg border bg-accent/50 px-3 py-2">
          <span className="text-sm font-medium">{selectedRows.length} selected</span>
          <div className="flex flex-wrap items-center gap-2">{bulkActions(selectedRows, () => setRowSelection({}))}</div>
          <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" onClick={() => setRowSelection({})}><X className="h-4 w-4" /></Button>
        </div>
      )}

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  return (
                    <TableHead key={header.id}>
                      {header.isPlaceholder ? null : canSort ? (
                        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={header.column.getToggleSortingHandler()}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>{Array.from({ length: visibleCount }).map((_, j) => (<TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>))}</TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow><TableCell colSpan={visibleCount} className="h-24 text-center text-muted-foreground">{emptyMessage}</TableCell></TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-state={row.getIsSelected() && "selected"}
                  onClick={() => onRowClick?.(row.original)} className={cn(onRowClick && "cursor-pointer")}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>{table.getFilteredRowModel().rows.length} row{table.getFilteredRowModel().rows.length === 1 ? "" : "s"}</span>
          <div className="flex items-center gap-2">
            <span>Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}</span>
            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
