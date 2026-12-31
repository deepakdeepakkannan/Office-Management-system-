import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown, ArrowDownUp, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Check, CheckCircle2, ChevronsUpDown, Clock3,
  Eye, Flag, Flame, Layers3, Minus, MoreHorizontal, Package, Pencil,
  Plus, Search, Star, Trash2, UserRound, X, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { APP_DATA_UPDATED_EVENT, apiJson } from "@/lib/api";
import { getAuthSession } from "@/lib/auth";

interface BacklogStory {
  id: string;
  storyNo: string;
  title: string;
  storyType: StoryType;
  productId: string;
  productName: string;
  description: string;
  priority: "Critical" | "High" | "Medium" | "Low";
  status: StoryStatus;
  deadline: string;
  storyPoints: number;
  assigneeResourceId: string;
  assigneeName: string;
  assigneeAvatarUrl: string | null;
  assigneeResourceIds: string[];
  productLeadResourceId: string;
  productLeadName: string;
  productLeadAvatarUrl: string | null;
}

interface BacklogOptions {
  products: Array<{
    id: string;
    name: string;
    productLeadName: string;
    productLeadUserId: string;
    teamMembers: Array<{ id: string; name: string }>;
  }>;
  resources: Array<{ id: string; name: string }>;
}

interface StoryForm {
  storyNo: string;
  title: string;
  storyType: StoryType | "";
  productId: string;
  description: string;
  priority: string;
  deadline: string;
  storyPoints: string;
  assigneeResourceId: string;
  assigneeResourceIds: string[];
  productLeadResourceId: string;
}

type SortField = "storyNo" | "title" | "productName" | "description" | "priority" | "deadline" | "storyPoints" | "assigneeName";
type SortState = { field: SortField; direction: "asc" | "desc" };
type StoryType = "Ticket" | "Bug" | "Request" | "Task";
type StoryStatus = "To Do" | "In Progress" | "Review" | "Testing" | "Done Story" | "Blocked Story";

const STORY_TYPES: StoryType[] = ["Ticket", "Bug", "Request", "Task"];
const PENDING_STORY_STATUS: StoryStatus = "To Do";
const COMPLETED_STORY_STATUS: StoryStatus = "Done Story";

const EMPTY_FORM: StoryForm = {
  storyNo: "",
  title: "",
  storyType: "",
  productId: "",
  description: "",
  priority: "",
  deadline: "",
  storyPoints: "",
  assigneeResourceId: "",
  assigneeResourceIds: [],
  productLeadResourceId: "",
};
const PAGE_SIZE = 5;

function displayDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" })
    .format(new Date(`${value}T00:00:00`));
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join("")
    .toUpperCase() || "?";
}

function compareStories(left: BacklogStory, right: BacklogStory, field: SortField) {
  if (field === "storyPoints") return left.storyPoints - right.storyPoints;
  if (field === "deadline") return left.deadline.localeCompare(right.deadline);
  return left[field].localeCompare(right[field], undefined, { numeric: true, sensitivity: "base" });
}

function PriorityBadge({ priority, compact = false }: { priority: BacklogStory["priority"]; compact?: boolean }) {
  const Icon = priority === "Critical" ? Flame : priority === "High" ? ArrowUp : priority === "Medium" ? Minus : ArrowDown;
  const style = priority === "Critical"
    ? "bg-red-100 text-red-800"
    : priority === "High"
      ? "bg-rose-100 text-rose-700"
      : priority === "Medium"
        ? "bg-amber-100 text-amber-700"
        : "bg-emerald-100 text-emerald-700";

  return (
    <span className={`inline-flex items-center rounded-full font-medium ${compact ? "gap-0.5 px-1 py-0.5 text-[11px] leading-tight" : "gap-1 px-2.5 py-1 text-xs"} ${style}`}>
      <Icon size={compact ? 10 : 12} strokeWidth={2.5} />
      {priority}
    </span>
  );
}

function MetricCard({
  title,
  value,
  icon: Icon,
  iconStyle,
  lineStyle,
  sparkline,
}: {
  title: string;
  value: number;
  icon: LucideIcon;
  iconStyle: string;
  lineStyle: string;
  sparkline: string;
}) {
  return (
    <div className="flex min-h-[88px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200/80 bg-white px-1 py-2 text-center shadow-sm min-[900px]:min-h-[112px] min-[1400px]:min-h-[72px] min-[1400px]:flex-row min-[1400px]:gap-2 min-[1400px]:px-2 min-[1800px]:gap-3 min-[1800px]:px-3">
      <span className={`hidden h-8 w-8 shrink-0 place-items-center rounded-full min-[900px]:grid min-[1800px]:h-10 min-[1800px]:w-10 ${iconStyle}`}>
        <Icon size={21} strokeWidth={2.4} />
      </span>
      <div className="w-full min-w-0 min-[1400px]:w-auto">
        <p className="min-h-[3.2em] break-words text-[9px] font-medium leading-tight text-slate-600 min-[600px]:text-[10px] min-[900px]:text-[11px] min-[1400px]:min-h-[2.4em] min-[1400px]:text-xs min-[1800px]:text-sm">{title}</p>
        <p className="text-sm font-bold leading-5 text-slate-900 min-[600px]:text-base min-[1400px]:text-xl min-[1800px]:text-2xl">{value.toLocaleString()}</p>
      </div>
      <svg className="ml-auto hidden h-9 w-14 shrink-0 self-end min-[1800px]:block" viewBox="0 0 64 32" fill="none" aria-hidden="true">
        <path d={sparkline} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={lineStyle} />
      </svg>
    </div>
  );
}

function BacklogForm({
  open,
  onOpenChange,
  story,
  options,
  optionsLoading,
  optionsError,
  saving,
  storyNumberLoading,
  storyNumberError,
  generatedStoryNo,
  onNumberContextChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  story: BacklogStory | null;
  options: BacklogOptions;
  optionsLoading: boolean;
  optionsError: string | null;
  saving: boolean;
  storyNumberLoading: boolean;
  storyNumberError: string | null;
  generatedStoryNo: string;
  onNumberContextChange: (storyType: StoryType | null) => void;
  onSave: (form: StoryForm) => Promise<void>;
}) {
  const [form, setForm] = useState<StoryForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [productLeadOpen, setProductLeadOpen] = useState(false);
  const assigneeQuery = assigneeSearch.trim().toLowerCase();
  const availableAssignees = options.resources.filter(resource =>
    !form.assigneeResourceIds.includes(resource.id)
    && resource.name.toLowerCase().includes(assigneeQuery)
  );

  useEffect(() => {
    setForm(story ? {
      storyNo: story.storyNo,
      title: story.title,
      storyType: story.storyType,
      productId: story.productId,
      description: story.description,
      priority: story.priority,
      deadline: story.deadline,
      storyPoints: String(story.storyPoints),
      assigneeResourceId: story.assigneeResourceId,
      assigneeResourceIds: story.assigneeResourceIds ?? [],
      productLeadResourceId: story.productLeadResourceId,
    } : EMPTY_FORM);
    setFormError(null);
    setAssigneeSearch("");
    setProductLeadOpen(false);
  }, [open, story]);

  useEffect(() => {
    if (open && generatedStoryNo) {
      setForm(current => ({ ...current, storyNo: generatedStoryNo }));
    }
  }, [generatedStoryNo, open, story]);

  const needsGeneratedNumber = !story
    || form.storyType !== story.storyType;
  const storyType = form.storyType;

  useEffect(() => {
    if (!open || !needsGeneratedNumber || !storyType) return;

    const refreshPreview = () => onNumberContextChange(storyType);
    const intervalId = window.setInterval(refreshPreview, 15000);
    window.addEventListener("focus", refreshPreview);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshPreview);
    };
  }, [needsGeneratedNumber, onNumberContextChange, open, storyType]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.storyNo.trim() || !form.storyType || !form.productId
      || !form.description.trim() || !form.priority || !form.deadline
      || !form.productLeadResourceId || form.assigneeResourceIds.length === 0) {
      setFormError("Complete all fields before saving.");
      return;
    }
    const points = Number(form.storyPoints);
    if (!Number.isSafeInteger(points) || points < 1) {
      setFormError("Story points must be a positive whole number.");
      return;
    }
    setFormError(null);
    await onSave(form);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{story ? "Edit backlog story" : "Add backlog story"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="story-type">Story Type</Label>
            <Select value={form.storyType} onValueChange={value => {
              const storyType = STORY_TYPES.find(candidate => candidate === value);
              if (!storyType || storyType === form.storyType) return;
              const returningToOriginalType = Boolean(story && storyType === story.storyType);
              setForm(current => ({
                ...current,
                storyType,
                storyNo: returningToOriginalType ? story?.storyNo ?? "" : "",
              }));
              onNumberContextChange(returningToOriginalType ? null : storyType);
            }}>
              <SelectTrigger id="story-type" aria-label="Story Type" aria-required="true">
                <SelectValue placeholder="Select a story type" />
              </SelectTrigger>
              <SelectContent>
                {STORY_TYPES.map(storyType => <SelectItem key={storyType} value={storyType}>{storyType}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="story-number">Story No</Label>
            <Input
              id="story-number"
              value={form.storyNo}
              readOnly
              aria-readonly="true"
              placeholder={
                storyNumberLoading
                  ? "Generating story number..."
                  : !form.storyType
                    ? "Select a story type first"
                    : "Story number unavailable"
              }
              required
            />
            {form.storyType && form.productId && (
              <p className="text-xs text-muted-foreground">
                Preview only; the number may update on save if another story is created first.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="story-description">Description</Label>
            <Textarea
              id="story-description"
              required
              rows={5}
              value={form.description}
              onChange={event => setForm(current => ({ ...current, description: event.target.value }))}
              placeholder="Describe the user story and expected outcome"
              className="resize-y"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="story-priority">Priority</Label>
              <Select value={form.priority} onValueChange={priority => setForm(current => ({ ...current, priority }))}>
                <SelectTrigger id="story-priority" aria-label="Priority">
                  <SelectValue placeholder="Select priority" />
                </SelectTrigger>
                <SelectContent>
                  {["Critical", "High", "Medium", "Low"].map(priority => (
                    <SelectItem key={priority} value={priority}>{priority}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="story-points">Story Points</Label>
              <Input
                id="story-points"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                required
                value={form.storyPoints}
                onChange={event => setForm(current => ({ ...current, storyPoints: event.target.value }))}
                placeholder="e.g. 5"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="story-product-lead">Product Lead</Label>
              <Popover open={productLeadOpen} onOpenChange={setProductLeadOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="story-product-lead"
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={productLeadOpen}
                    aria-label="Product Lead"
                    className="h-10 w-full justify-between px-3 font-normal"
                  >
                    <span className={form.productLeadResourceId ? "truncate" : "truncate text-muted-foreground"}>
                      {options.resources.find(resource => resource.id === form.productLeadResourceId)?.name
                        ?? (optionsLoading
                          ? "Loading resources..."
                          : optionsError
                            ? "Unable to load resources"
                            : options.resources.length === 0
                              ? "No resources available"
                              : "Select a Product Lead")}
                    </span>
                    <ChevronsUpDown size={16} className="ml-2 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search resources..." />
                    <CommandList>
                      {optionsLoading || optionsError || options.resources.length === 0 ? (
                        <CommandEmpty>
                          {optionsLoading
                            ? "Loading resources..."
                            : optionsError
                              ? "Unable to load resources."
                              : "No resources available"}
                        </CommandEmpty>
                      ) : (
                        <>
                          <CommandEmpty>No matching resources.</CommandEmpty>
                          <CommandGroup>
                            {options.resources.map(resource => (
                              <CommandItem
                                key={resource.id}
                                value={`${resource.name} ${resource.id}`}
                                onSelect={() => {
                                  setForm(current => ({ ...current, productLeadResourceId: resource.id }));
                                  setProductLeadOpen(false);
                                }}
                              >
                                <Check
                                  size={16}
                                  className={`mr-2 ${form.productLeadResourceId === resource.id ? "opacity-100" : "opacity-0"}`}
                                />
                                {resource.name}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </>
                      )}
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            {form.productId && (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="story-assignees">Assignee</Label>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="story-assignees"
                    className="pl-8"
                    value={assigneeSearch}
                    onChange={event => setAssigneeSearch(event.target.value)}
                    placeholder="Search resources..."
                  />
                </div>
                <div className="max-h-32 overflow-y-auto rounded-md border border-input bg-popover p-1">
                  {availableAssignees.length > 0
                    ? availableAssignees.map(resource => (
                        <button
                          type="button"
                          key={resource.id}
                          className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                          onClick={() => setForm(current => ({
                            ...current,
                            assigneeResourceIds: [...new Set([...current.assigneeResourceIds, resource.id])],
                            assigneeResourceId: current.assigneeResourceId || resource.id,
                          }))}
                        >
                          {resource.name}
                        </button>
                      ))
                    : <p className="px-2 py-1.5 text-sm text-muted-foreground">No resources found.</p>}
                </div>
                {form.assigneeResourceIds.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {form.assigneeResourceIds.map(resourceId => {
                      const resource = options.resources.find(candidate => candidate.id === resourceId);
                      return (
                        <span key={resourceId} className="inline-flex items-center gap-1 rounded-full border bg-secondary px-2 py-1 text-xs">
                          {resource?.name ?? resourceId}
                          <button
                            type="button"
                            aria-label={`Remove ${resource?.name ?? resourceId}`}
                            onClick={() => setForm(current => {
                              const assigneeResourceIds = current.assigneeResourceIds.filter(id => id !== resourceId);
                              return {
                                ...current,
                                assigneeResourceIds,
                                assigneeResourceId: assigneeResourceIds[0] ?? "",
                              };
                            })}
                          >
                            <X size={12} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="product-name">Product Name</Label>
              <Select value={form.productId} onValueChange={productId => {
                if (productId === form.productId) return;
                setForm(current => ({ ...current, productId, assigneeResourceId: "", assigneeResourceIds: [] }));
                setAssigneeSearch("");
              }}>
                <SelectTrigger id="product-name" aria-label="Product Name" disabled={optionsLoading || Boolean(optionsError)}>
                  <SelectValue placeholder={optionsLoading ? "Loading products..." : "Select a product"} />
                </SelectTrigger>
                <SelectContent>
                  {options.products.map(product => (
                    <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {options.products.length === 0 && !optionsLoading && !optionsError && (
                <p className="text-xs text-muted-foreground">No products are available for your account.</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="story-deadline">Deadline</Label>
              <Input
                id="story-deadline"
                type="date"
                required
                value={form.deadline}
                onChange={event => setForm(current => ({ ...current, deadline: event.target.value }))}
              />
            </div>
          </div>
          {(formError || storyNumberError || optionsError) && (
            <p role="alert" className="text-sm text-destructive">{formError ?? storyNumberError ?? optionsError}</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || storyNumberLoading || !form.storyNo || Boolean(storyNumberError)
                || optionsLoading || Boolean(optionsError) || !options.products.length
                || !form.productLeadResourceId || !options.resources.length || form.assigneeResourceIds.length === 0}
            >
              {saving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function BacklogManagement() {
  const { toast } = useToast();
  const canManage = ["ADMIN", "SUPER_ADMIN"].includes(getAuthSession()?.user.role ?? "");
  const [stories, setStories] = useState<BacklogStory[]>([]);
  const [options, setOptions] = useState<BacklogOptions>({ products: [], resources: [] });
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatedStoryNo, setGeneratedStoryNo] = useState("");
  const [storyNumberLoading, setStoryNumberLoading] = useState(false);
  const [storyNumberError, setStoryNumberError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState>({ field: "storyNo", direction: "desc" });
  const [storyDialogOpen, setStoryDialogOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<BacklogStory | null>(null);
  const [viewingStory, setViewingStory] = useState<BacklogStory | null>(null);
  const [deletingStory, setDeletingStory] = useState<BacklogStory | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const storyNumberRequest = useRef(0);

  const loadStories = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await apiJson<{ stories: BacklogStory[] }>("/backlog");
      setStories(payload.stories);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load backlog stories.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    try {
      const payload = await apiJson<BacklogOptions>("/backlog/options");
      setOptions(payload);
      setOptionsError(null);
    } catch (error) {
      setOptionsError(error instanceof Error ? error.message : "Unable to load products and resources.");
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStories();
    void loadOptions();
    const refresh = () => {
      void loadStories();
      void loadOptions();
    };
    window.addEventListener(APP_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(APP_DATA_UPDATED_EVENT, refresh);
  }, [loadOptions, loadStories]);

  const filteredStories = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matches = stories.filter(story => {
      const matchesSearch = !query || [
        story.storyNo,
        story.title,
        story.storyType,
        story.productName,
        story.description,
        story.priority,
        story.status,
        story.deadline,
        String(story.storyPoints),
        story.assigneeName,
        story.assigneeResourceId,
      ].some(value => value.toLocaleLowerCase().includes(query));
      return matchesSearch
        && (productFilter === "all" || story.productId === productFilter)
        && (priorityFilter === "all" || story.priority === priorityFilter)
        && (assigneeFilter === "all" || story.assigneeResourceId === assigneeFilter);
    });
    return matches.sort((left, right) => {
      const compared = compareStories(left, right, sort.field);
      return sort.direction === "asc" ? compared : -compared;
    });
  }, [assigneeFilter, priorityFilter, productFilter, search, sort, stories]);

  const pendingStories = stories.filter(story => story.status === PENDING_STORY_STATUS);
  const completedStories = stories.filter(story => story.status === COMPLETED_STORY_STATUS);
  const totalStoryPoints = stories.reduce((total, story) => total + story.storyPoints, 0);
  const pendingStoryPoints = pendingStories.reduce((total, story) => total + story.storyPoints, 0);
  const burnedStoryPoints = completedStories.reduce((total, story) => total + story.storyPoints, 0);
  const pageCount = Math.max(1, Math.ceil(filteredStories.length / PAGE_SIZE));
  const pageStories = filteredStories.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const requestStoryNumber = useCallback((storyType: StoryType | null) => {
    const requestId = ++storyNumberRequest.current;
    setGeneratedStoryNo("");
    setStoryNumberError(null);
    if (!storyType) {
      setStoryNumberLoading(false);
      return;
    }

    setStoryNumberLoading(true);
    void apiJson<{ storyNo: string }>(
      `/backlog/next-story-number?storyType=${encodeURIComponent(storyType)}`,
    )
      .then(payload => {
        if (storyNumberRequest.current === requestId) setGeneratedStoryNo(payload.storyNo);
      })
      .catch(error => {
        if (storyNumberRequest.current === requestId) {
          setStoryNumberError(error instanceof Error ? error.message : "Unable to generate a story number.");
        }
      })
      .finally(() => {
        if (storyNumberRequest.current === requestId) setStoryNumberLoading(false);
      });
  }, []);

  const openNewStory = () => {
    storyNumberRequest.current += 1;
    setEditingStory(null);
    setGeneratedStoryNo("");
    setStoryNumberError(null);
    setStoryNumberLoading(false);
    setStoryDialogOpen(true);
    void loadOptions();
  };

  const openEditStory = (story: BacklogStory) => {
    storyNumberRequest.current += 1;
    setGeneratedStoryNo("");
    setStoryNumberError(null);
    setStoryNumberLoading(false);
    setEditingStory(story);
    setStoryDialogOpen(true);
    void loadOptions();
  };

  const saveStory = async (form: StoryForm) => {
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        storyType: form.storyType,
        productId: form.productId,
        description: form.description.trim(),
        priority: form.priority,
        deadline: form.deadline,
        storyPoints: Number(form.storyPoints),
        assigneeResourceId: form.assigneeResourceId,
        assigneeResourceIds: form.assigneeResourceIds,
        productLeadResourceId: form.productLeadResourceId,
      };
      if (editingStory) {
        const result = await apiJson<{ story: BacklogStory }>(`/backlog/${encodeURIComponent(editingStory.id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast({ title: "Story updated", description: `${result.story.storyNo} was updated.` });
      } else {
        const result = await apiJson<{ story: BacklogStory }>("/backlog", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast({ title: "Story added", description: `${result.story.storyNo} was added to the backlog.` });
      }
      setStoryDialogOpen(false);
      setEditingStory(null);
      setGeneratedStoryNo("");
      await loadStories();
    } catch (error) {
      toast({
        title: "Unable to save story",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteStory = async () => {
    if (!deletingStory) return;
    setSaving(true);
    try {
      await apiJson<void>(`/backlog/${encodeURIComponent(deletingStory.id)}`, { method: "DELETE" });
      toast({ title: "Story deleted", description: `${deletingStory.storyNo} was removed from the backlog.` });
      setDeletingStory(null);
      await loadStories();
    } catch (error) {
      toast({
        title: "Unable to delete story",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const renderStoryActions = (story: BacklogStory) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 rounded-md"
          aria-label={`Actions for ${story.storyNo}`}
        >
          <MoreHorizontal size={17} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem onSelect={() => setViewingStory(story)}>
          <Eye size={14} /> View details
        </DropdownMenuItem>
        {canManage && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => openEditStory(story)}>
              <Pencil size={14} /> Edit story
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => setDeletingStory(story)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 size={14} /> Delete story
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) => {
    const firstPage = Math.max(1, Math.min(page - 2, pageCount - 4));
    return firstPage + index;
  });

  const toggleSort = (field: SortField) => {
    setSort(current => ({
      field,
      direction: current.field === field && current.direction === "asc" ? "desc" : "asc",
    }));
    setPage(1);
  };

  const sortButton = (field: SortField, label: string) => (
    <button
      type="button"
      onClick={() => toggleSort(field)}
      className="inline-flex items-center gap-1.5 font-semibold hover:text-foreground"
      aria-label={`Sort by ${label}`}
    >
      {label}<ArrowDownUp size={13} className={sort.field === field ? "text-primary" : "text-muted-foreground/60"} />
    </button>
  );

  return (
    <section className="space-y-5">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <Layers3 className="h-8 w-8 shrink-0 text-blue-600" strokeWidth={2.8} />
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Backlog Management</h1>
        </div>
        {canManage && (
          <Button
            onClick={openNewStory}
            className="gap-2 rounded-xl bg-blue-600 px-5 shadow-md shadow-blue-600/20 transition-all hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-lg self-start sm:self-auto"
          >
            <Plus size={16} /> Add Backlog
          </Button>
        )}
      </header>

      <div className="grid w-full min-w-0 grid-cols-6 gap-1 sm:gap-2">
          <MetricCard title="Total Stories" value={stories.length} icon={Package}
            iconStyle="bg-blue-100 text-blue-600" lineStyle="text-blue-500" sparkline="M2 25 C10 25 12 23 18 24 S28 22 32 19 S41 20 47 15 S57 14 62 8" />
          <MetricCard title="Pending Stories" value={pendingStories.length} icon={Clock3}
            iconStyle="bg-amber-100 text-amber-600" lineStyle="text-amber-400" sparkline="M2 25 C9 24 11 22 17 23 S25 19 30 18 S38 22 43 16 S53 15 57 10 S61 9 62 6" />
          <MetricCard title="Completed Stories" value={completedStories.length} icon={CheckCircle2}
            iconStyle="bg-emerald-100 text-emerald-600" lineStyle="text-emerald-400" sparkline="M2 27 C8 26 12 24 18 25 S27 22 33 21 S41 17 46 18 S54 14 58 10 S61 9 62 5" />
          <MetricCard title="Total Story Points" value={totalStoryPoints} icon={Star}
            iconStyle="bg-blue-100 text-blue-600" lineStyle="text-blue-500" sparkline="M2 25 C10 25 12 23 18 24 S28 22 32 19 S41 20 47 15 S57 14 62 8" />
          <MetricCard title="Pending Story Points" value={pendingStoryPoints} icon={Clock3}
            iconStyle="bg-amber-100 text-amber-600" lineStyle="text-amber-400" sparkline="M2 25 C9 24 11 22 17 23 S25 19 30 18 S38 22 43 16 S53 15 57 10 S61 9 62 6" />
          <MetricCard title="Burned Story Points" value={burnedStoryPoints} icon={Flame}
            iconStyle="bg-emerald-100 text-emerald-600" lineStyle="text-emerald-400" sparkline="M2 27 C8 26 12 24 18 25 S27 22 33 21 S41 17 46 18 S54 14 58 10 S61 9 62 5" />
      </div>

      {loadError && (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {loadError}
        </div>
      )}
      {optionsError && (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {optionsError}
        </div>
      )}

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap">
          <div className="relative w-full sm:max-w-[290px] sm:flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <Input
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search backlog stories..."
              aria-label="Search backlog stories"
              className="h-10 rounded-full border-slate-200 bg-white pl-9 shadow-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Select value={productFilter} onValueChange={value => { setProductFilter(value); setPage(1); }}>
              <SelectTrigger aria-label="Filter by product" className="h-10 min-w-0 rounded-full bg-white sm:w-[140px]">
                <Package size={15} className="mr-2 shrink-0 text-slate-600" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Product</SelectItem>
                {options.products.map(product => <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={priorityFilter} onValueChange={value => { setPriorityFilter(value); setPage(1); }}>
              <SelectTrigger aria-label="Filter by priority" className="h-10 min-w-0 rounded-full bg-white sm:w-[130px]">
                <Flag size={15} className="mr-2 shrink-0 text-slate-600" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Priority</SelectItem>
                {(["Critical", "High", "Medium", "Low"] as const).map(priority => <SelectItem key={priority} value={priority}>{priority}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={assigneeFilter} onValueChange={value => { setAssigneeFilter(value); setPage(1); }}>
              <SelectTrigger aria-label="Filter by assignee" className="h-10 min-w-0 rounded-full bg-white sm:w-[145px]">
                <UserRound size={15} className="mr-2 shrink-0 text-slate-600" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Assignee</SelectItem>
                {options.resources.map(resource => <SelectItem key={resource.id} value={resource.id}>{resource.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="min-w-0">
            <Table className="w-full table-fixed text-xs leading-snug">
              <colgroup>
                <col span={2} className="w-[10.7142857%]" />
                <col className="w-[25%]" />
                <col span={5} className="w-[10.7142857%]" />
              </colgroup>
              <TableHeader className="[&_tr]:border-b">
                <TableRow className="bg-blue-50/80 hover:bg-blue-50/80">
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("storyNo", "Story No")}</TableHead>
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("productName", "Product Name")}</TableHead>
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("description", "Description")}</TableHead>
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("priority", "Priority")}</TableHead>
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("deadline", "Deadline")}</TableHead>
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("storyPoints", "Story Points")}</TableHead>
                  <TableHead className="px-1 text-[11px] leading-tight">{sortButton("assigneeName", "Product Lead")}</TableHead>
                  <TableHead className="px-1 text-right text-[11px] leading-tight">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={8} className="h-28 px-1 text-center text-muted-foreground">Loading backlog stories...</TableCell></TableRow>
                ) : pageStories.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-28 px-1 text-center text-muted-foreground">
                      {stories.length === 0 ? "No backlog stories yet." : "No stories match your filters."}
                    </TableCell>
                  </TableRow>
                ) : pageStories.map(story => (
                  <TableRow key={story.id} className="transition-colors hover:bg-blue-50/40">
                    <TableCell className="break-all px-1 py-2 text-[10px] font-semibold leading-tight text-slate-800">{story.storyNo}</TableCell>
                    <TableCell className="px-1 py-2">
                      <div className="flex min-w-0 items-start gap-1">
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-blue-600 text-white">
                          <Package size={12} />
                        </span>
                        <span className="min-w-0 break-words text-xs leading-snug text-slate-800" title={story.productName}>{story.productName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal px-1 py-2 text-xs leading-snug text-slate-700 [overflow-wrap:anywhere]" title={story.description}>{story.description}</TableCell>
                    <TableCell className="px-1 py-2"><PriorityBadge priority={story.priority} compact /></TableCell>
                    <TableCell className="px-1 py-2 text-slate-700">
                      <span className="flex items-start gap-1 text-[11px] leading-tight"><CalendarDays size={11} className="mt-0.5 shrink-0 text-slate-500" />{displayDate(story.deadline)}</span>
                    </TableCell>
                    <TableCell className="px-1 py-2">
                      <span className="inline-flex min-w-0 justify-center rounded-full bg-blue-50 px-1 py-0.5 text-[11px] font-semibold leading-tight text-blue-700">{story.storyPoints}</span>
                    </TableCell>
                    <TableCell className="px-1 py-2">
                      <div className="flex min-w-0 items-start gap-1">
                        <Avatar className="h-5 w-5 shrink-0 border border-border">
                          <AvatarImage src={story.productLeadAvatarUrl ?? undefined} alt="" />
                          <AvatarFallback className="bg-primary/10 text-[8px] font-semibold text-primary">{initials(story.productLeadName)}</AvatarFallback>
                        </Avatar>
                        <span className="min-w-0 break-words text-[11px] leading-tight text-slate-700" title={story.productLeadName}>{story.productLeadName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="px-0.5 py-2"><div className="flex justify-end">{renderStoryActions(story)}</div></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {filteredStories.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-600">
                Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredStories.length)} of {filteredStories.length} stories
              </p>
              {pageCount > 1 && (
                <div className="flex items-center justify-end gap-1">
                  <Button type="button" size="icon" variant="outline" aria-label="Previous page" className="h-8 w-8 rounded-lg"
                    disabled={page <= 1} onClick={() => setPage(current => Math.max(1, current - 1))}>
                    <ChevronLeft size={15} />
                  </Button>
                  {pageNumbers.map(pageNumber => (
                    <Button key={pageNumber} type="button" size="icon" variant={page === pageNumber ? "default" : "ghost"}
                      aria-label={`Page ${pageNumber}`} aria-current={page === pageNumber ? "page" : undefined}
                      className={`h-8 w-8 rounded-lg ${page === pageNumber ? "bg-blue-600 hover:bg-blue-700" : ""}`}
                      onClick={() => setPage(pageNumber)}>
                      {pageNumber}
                    </Button>
                  ))}
                  <Button type="button" size="icon" variant="outline" aria-label="Next page" className="h-8 w-8 rounded-lg"
                    disabled={page >= pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))}>
                    <ChevronRight size={15} />
                  </Button>
                </div>
              )}
            </div>
          )}
      </div>

      <BacklogForm
        open={storyDialogOpen}
        onOpenChange={open => {
          setStoryDialogOpen(open);
          if (!open) {
            storyNumberRequest.current += 1;
            setStoryNumberLoading(false);
            setStoryNumberError(null);
            setGeneratedStoryNo("");
            setEditingStory(null);
          }
        }}
        story={editingStory}
        options={options}
        optionsLoading={optionsLoading}
        optionsError={optionsError}
        saving={saving}
        storyNumberLoading={storyNumberLoading}
        storyNumberError={storyNumberError}
        generatedStoryNo={generatedStoryNo}
        onNumberContextChange={requestStoryNumber}
        onSave={saveStory}
      />

      <Dialog open={Boolean(viewingStory)} onOpenChange={open => { if (!open) setViewingStory(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{viewingStory?.storyNo}</DialogTitle>
            <DialogDescription>Backlog story details</DialogDescription>
          </DialogHeader>
          {viewingStory && (
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <div><dt className="text-xs font-medium text-muted-foreground">Story Type</dt><dd className="mt-1 text-sm">{viewingStory.storyType}</dd></div>
              <div><dt className="text-xs font-medium text-muted-foreground">Product Name</dt><dd className="mt-1 text-sm">{viewingStory.productName}</dd></div>
              <div><dt className="text-xs font-medium text-muted-foreground">Priority</dt><dd className="mt-1 text-sm">{viewingStory.priority}</dd></div>
              <div><dt className="text-xs font-medium text-muted-foreground">Deadline</dt><dd className="mt-1 text-sm">{displayDate(viewingStory.deadline)}</dd></div>
              <div><dt className="text-xs font-medium text-muted-foreground">Story Points</dt><dd className="mt-1 text-sm">{viewingStory.storyPoints}</dd></div>
              <div className="flex items-center gap-2"><Avatar className="h-7 w-7"><AvatarImage src={viewingStory.assigneeAvatarUrl ?? undefined} alt="" /><AvatarFallback className="bg-primary/10 text-[10px] font-semibold text-primary">{initials(viewingStory.assigneeName)}</AvatarFallback></Avatar><div><dt className="text-xs font-medium text-muted-foreground">Assignee</dt><dd className="mt-1 text-sm">{viewingStory.assigneeName}</dd></div></div>
              <div className="sm:col-span-2"><dt className="text-xs font-medium text-muted-foreground">Description</dt><dd className="mt-1 whitespace-pre-wrap text-sm leading-6">{viewingStory.description}</dd></div>
            </dl>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewingStory(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deletingStory)} onOpenChange={open => { if (!open && !saving) setDeletingStory(null); }}>
        <AlertDialogContent className="w-[calc(100vw-2rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this backlog story?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingStory
                ? `${deletingStory.storyNo} will be permanently deleted. This action cannot be undone.`
                : "This story will be permanently deleted."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void deleteStory()} disabled={saving}>
              {saving ? "Deleting..." : "Delete story"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
