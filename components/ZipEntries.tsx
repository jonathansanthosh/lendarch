"use client";

import { useEffect, useState } from "react";

interface ZipEntry {
  name: string;
  size: number;
}

export function ZipEntries({ file }: { file: string }) {
  const [entries, setEntries] = useState<ZipEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancel = false;
    fetch(`/api/zip?file=${encodeURIComponent(file)}`)
      .then((response) => response.json())
      .then((body: { entries?: ZipEntry[]; error?: string }) => {
        if (cancel) return;
        if (body.error) setError(body.error);
        else setEntries(body.entries ?? []);
      })
      .catch(() => {
        if (!cancel) setError("The files inside this zip could not be listed.");
      });
    return () => {
      cancel = true;
    };
  }, [file]);

  if (error) return <p className="help zip-note">{error}</p>;
  if (!entries) return <p className="help zip-note">Reading the files inside this zip…</p>;
  if (!entries.length) return <p className="help zip-note">This zip has no files to show.</p>;
  return (
    <ul className="zip-entries">
      {entries.map((entry) => (
        <li key={entry.name}>{entry.name}</li>
      ))}
    </ul>
  );
}
