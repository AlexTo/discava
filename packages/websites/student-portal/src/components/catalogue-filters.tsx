/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Checkbox } from '@discava/common-shadcn/components/ui/checkbox';
import { Label } from '@discava/common-shadcn/components/ui/label';
import {
  LANGUAGE_LABELS,
  LEVEL_LABELS,
} from '@discava/common-web-utils/catalogue-labels';
import {
  type CatalogueFilters,
  DURATION_LABELS,
  hasCatalogueFilters,
  MIN_RATING_OPTIONS,
  NO_FILTERS,
  SORT_OPTIONS,
} from '../lib/catalogue-filters';

// What course.publicSearch accepts for each filter list
// (packages/apis/core-api/src/schema/search.ts).
const MAX_TAGS = 8;
const MAX_LEVELS = 10;
const MAX_LANGUAGES = 20;
const MAX_DURATIONS = 10;

export interface CatalogueFacets {
  categories: { id: string; name: string; slug: string; count: number }[];
  tags: { value: string; count: number }[];
  levels: { value: string; count: number }[];
  languages: { value: string; count: number }[];
  durationBands: { value: string; count: number }[];
}

interface Option {
  value: string;
  label: string;
  count: number;
}

const toggle = (values: string[], value: string, on: boolean) =>
  on ? [...values, value] : values.filter((item) => item !== value);

function Group({
  name,
  options,
  selected,
  max,
  onChange,
}: {
  name: string;
  options: Option[];
  selected: string[];
  // How many values the search accepts; past it the unticked ones are off.
  max?: number;
  onChange: (values: string[]) => void;
}) {
  if (options.length === 0) {
    return null;
  }
  const full = max !== undefined && selected.length >= max;
  return (
    <fieldset className="space-y-1">
      <legend className="mb-2 text-sm font-semibold">{name}</legend>
      {full && (
        <p className="mb-2 text-xs text-muted-foreground">
          Up to {max} at a time.
        </p>
      )}
      {options.map(({ value, label, count }) => {
        const id = `filter-${name}-${value}`;
        return (
          <Label
            key={value}
            className="flex min-h-6 cursor-pointer items-center gap-2 py-1 font-normal"
          >
            <Checkbox
              id={id}
              checked={selected.includes(value)}
              disabled={full && !selected.includes(value)}
              onCheckedChange={(checked) =>
                onChange(toggle(selected, value, checked === true))
              }
            />
            <span>
              {label} <span className="text-muted-foreground">({count})</span>
            </span>
          </Label>
        );
      })}
    </fieldset>
  );
}

const selectClass =
  'border-input bg-background h-9 w-full rounded-md border px-3 text-sm shadow-xs';

// A native select: the choice is in the address, and a screen reader and the
// keyboard get it for free.
function SortAndRating({
  filters,
  onChange,
}: {
  filters: CatalogueFilters;
  onChange: (filters: CatalogueFilters) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="catalogue-sort" className="text-sm font-semibold">
          Sort by
        </Label>
        <select
          id="catalogue-sort"
          className={selectClass}
          value={filters.sort ?? 'relevance'}
          onChange={(event) => {
            const { sort: _, ...rest } = filters;
            const sort = event.target.value;
            onChange(
              sort === 'rating' || sort === 'newest' ? { ...rest, sort } : rest,
            );
          }}
        >
          {SORT_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="catalogue-min-rating" className="text-sm font-semibold">
          Minimum rating
        </Label>
        <select
          id="catalogue-min-rating"
          className={selectClass}
          value={filters.minRating ?? ''}
          onChange={(event) => {
            const { minRating: _, ...rest } = filters;
            const found = MIN_RATING_OPTIONS.find(
              ({ value }) => String(value) === event.target.value,
            );
            onChange(found ? { ...rest, minRating: found.value } : rest);
          }}
        >
          <option value="">Any</option>
          {MIN_RATING_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * The catalogue's filter panel, shared by the home page and search: one group
 * each for category, level, language, duration and tags, every value with its
 * count (what picking it would give, with the other filters kept). The
 * category group is left out where the category is fixed.
 */
export function CatalogueFilterPanel({
  facets,
  filters,
  onChange,
  showCategory = true,
}: {
  facets: CatalogueFacets;
  filters: CatalogueFilters;
  onChange: (filters: CatalogueFilters) => void;
  showCategory?: boolean;
}) {
  return (
    <aside aria-label="Filters" className="space-y-6">
      {hasCatalogueFilters(filters) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(NO_FILTERS)}
        >
          Clear filters
        </Button>
      )}
      <SortAndRating filters={filters} onChange={onChange} />
      {showCategory && (
        <Group
          name="Category"
          options={facets.categories.map(({ slug, name, count }) => ({
            value: slug,
            label: name,
            count,
          }))}
          selected={filters.category ? [filters.category] : []}
          onChange={(values) =>
            // One category at a time: the newest pick replaces the last.
            onChange({
              ...filters,
              category: values.find((slug) => slug !== filters.category),
            })
          }
        />
      )}
      <Group
        name="Level"
        options={facets.levels.map(({ value, count }) => ({
          value,
          label: LEVEL_LABELS[value] ?? value,
          count,
        }))}
        selected={filters.levels}
        max={MAX_LEVELS}
        onChange={(levels) => onChange({ ...filters, levels })}
      />
      <Group
        name="Language"
        options={facets.languages.map(({ value, count }) => ({
          value,
          label: LANGUAGE_LABELS[value] ?? value,
          count,
        }))}
        selected={filters.languages}
        max={MAX_LANGUAGES}
        onChange={(languages) => onChange({ ...filters, languages })}
      />
      <Group
        name="Duration"
        options={facets.durationBands.map(({ value, count }) => ({
          value,
          label: DURATION_LABELS[value] ?? value,
          count,
        }))}
        selected={filters.durations}
        max={MAX_DURATIONS}
        onChange={(durations) => onChange({ ...filters, durations })}
      />
      <Group
        name="Tags"
        options={facets.tags.map(({ value, count }) => ({
          value,
          label: value,
          count,
        }))}
        selected={filters.tags}
        max={MAX_TAGS}
        onChange={(tags) => onChange({ ...filters, tags })}
      />
    </aside>
  );
}
