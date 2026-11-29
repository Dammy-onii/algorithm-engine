"use client";

import { useState } from "react";

import { ROLE_GROUPS } from "@/lib/live-interview/setup/kitTypes";

import { Select } from "./Select";

const OTHER = "__other";
const KNOWN = new Set(ROLE_GROUPS.flatMap((group) => group.roles));

/** The role the team is hiring for: a common role, or any other they type. */
export function RolePicker({
  id,
  value,
  onChange,
  className,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (role: string) => void;
  /** Classes for the free-text input shown for "Another role". */
  className: string;
  disabled?: boolean;
}) {
  const [typing, setTyping] = useState(false);
  const other = typing || (value !== "" && !KNOWN.has(value));
  return (
    <div className="space-y-2">
      <Select
        id={id}
        required
        disabled={disabled}
        className={value || other ? "" : "text-ink-40"}
        value={other ? OTHER : value}
        onChange={(event) => {
          const next = event.target.value;
          setTyping(next === OTHER);
          onChange(next === OTHER ? "" : next);
        }}
      >
        <option value="" disabled>
          Choose a role
        </option>
        {ROLE_GROUPS.map((group) => (
          <optgroup key={group.group} label={group.group}>
            {group.roles.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </optgroup>
        ))}
        <option value={OTHER}>Another role…</option>
      </Select>
      {other && (
        <input
          aria-label="Role you're hiring for"
          required
          autoFocus={typing}
          disabled={disabled}
          maxLength={120}
          className={className}
          placeholder="e.g. Motion designer"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
