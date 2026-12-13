"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";

import { btn, btnDanger, btnSolid, card, chip, pctText, tone } from "@/components/paper/ink";
import { endpoints, POST_TAGS, type Post, type PostIn } from "@/lib/api";
import { SECTORS } from "@/lib/market";
import { headline } from "@/lib/story";

const KEY = ["posts"];
const IST = "Asia/Kolkata";
const rise = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 } };

const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: IST });

function PostForm({ post, onDone }: { post?: Post; onDone: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<PostIn>({ tag: post?.tag ?? "Market", title: post?.title ?? "", body: post?.body ?? "" });
  const save = useMutation({
    mutationFn: (body: PostIn) => (post ? endpoints.editPost(post.id, body) : endpoints.createPost(body)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      onDone();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ ...form, title: form.title.trim() });
  };
  return (
    <form onSubmit={submit} aria-label={post ? "Edit post" : "Write a post"} className={`${card} grid gap-3 p-4`}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tag">
        {POST_TAGS.map((t) => (
          <button key={t} type="button" aria-pressed={form.tag === t} className={chip(form.tag === t)} onClick={() => setForm({ ...form, tag: t })}>
            {t}
          </button>
        ))}
      </div>
      <input
        aria-label="Title"
        placeholder="Title"
        maxLength={140}
        required
        value={form.title}
        onChange={(e) => setForm({ ...form, title: e.target.value })}
        className="rounded-md border border-ink-line bg-ink-bg px-3 py-2 font-paper text-xl outline-none focus:border-ink-muted"
      />
      <textarea
        aria-label="Post"
        placeholder="What did you see in the market?"
        maxLength={5000}
        rows={6}
        value={form.body}
        onChange={(e) => setForm({ ...form, body: e.target.value })}
        className="rounded-md border border-ink-line bg-ink-bg px-3 py-2 text-sm leading-relaxed outline-none focus:border-ink-muted"
      />
      {save.error && <p className="text-sm text-ink-down">{(save.error as Error).message}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={btn} onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className={btnSolid} disabled={save.isPending || !form.title.trim()}>
          {save.isPending ? "Saving…" : post ? "Save" : "Publish"}
        </button>
      </div>
    </form>
  );
}

function PostCard({ post, lead }: { post: Post; lead?: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const remove = useMutation({
    mutationFn: () => endpoints.deletePost(post.id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
  if (editing) return <PostForm post={post} onDone={() => setEditing(false)} />;
  return (
    <motion.article layout variants={rise} aria-label={post.title} className={lead ? "border-b border-ink-line pb-6" : "border-t border-ink-line pt-4"}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-warn">{post.tag}</p>
      <h3 className={`mt-1 font-paper leading-tight ${lead ? "text-3xl md:text-[42px]" : "text-[22px]"}`}>{post.title}</h3>
      <p className="mt-1.5 text-xs text-ink-muted">
        {post.author} · {stamp(post.created_at)}
        {post.edited && " · edited"}
      </p>
      {post.body && <p className={`mt-3 whitespace-pre-wrap leading-relaxed text-ink-dim ${lead ? "text-[15px] md:columns-2 md:gap-8" : "line-clamp-6 text-sm"}`}>{post.body}</p>}
      {post.mine && (
        <div className="mt-3 flex gap-2">
          <button type="button" className={btn} onClick={() => setEditing(true)}>
            Edit
          </button>
          {sure ? (
            <button type="button" className={btnDanger} disabled={remove.isPending} onClick={() => remove.mutate()}>
              Yes, delete
            </button>
          ) : (
            <button type="button" className={btn} onClick={() => setSure(true)}>
              Delete
            </button>
          )}
        </div>
      )}
    </motion.article>
  );
}

function DayInNumbers() {
  const overview = useQuery({ queryKey: ["overview"], queryFn: endpoints.overview, staleTime: 60_000 });
  const patterns = useQuery({ queryKey: ["pattern-journal"], queryFn: endpoints.patternJournal, staleTime: 5 * 60_000 });
  const indices = overview.data?.indices ?? [];
  const cells = overview.data?.heatmap ?? [];
  const sectors = indices.filter((i) => SECTORS.has(i.symbol)).sort((a, b) => Number(b.change_pct) - Number(a.change_pct));
  const vix = indices.find((i) => i.symbol === "INDIAVIX");
  const signals = patterns.data?.signals ?? [];
  const latest = signals.reduce((a, s) => (s.formed > a ? s.formed : a), "");
  const rows: [string, string, string][] = [
    ["Nifty 50 stocks up", cells.length ? `${cells.filter((c) => Number(c.change_pct) > 0).length} / ${cells.length}` : "–", ""],
    ["Top sector", sectors[0] ? `${sectors[0].name} ${pctText(sectors[0].change_pct)}` : "–", sectors[0] ? tone(sectors[0].change_pct) : ""],
    ["Weakest", sectors.at(-1) ? `${sectors.at(-1)!.name} ${pctText(sectors.at(-1)!.change_pct)}` : "–", sectors.at(-1) ? tone(sectors.at(-1)!.change_pct) : ""],
    ["India VIX", vix ? `${Number(vix.ltp).toFixed(2)} ${pctText(vix.change_pct)}` : "–", ""],
    ["★ patterns", latest ? String(signals.filter((s) => s.formed === latest).length) : "–", ""],
  ];
  return (
    <motion.section variants={rise} aria-label="The day in numbers" className={`${card} p-4`}>
      <h2 className="font-paper text-xl">The day in numbers</h2>
      <dl className="mt-2">
        {rows.map(([k, v, t]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 border-b border-ink-line py-2 text-[13px] last:border-0">
            <dt className="text-ink-muted">{k}</dt>
            <dd className={`truncate text-right font-num ${t}`}>{v}</dd>
          </div>
        ))}
      </dl>
    </motion.section>
  );
}

export function DailyView() {
  const [writing, setWriting] = useState(false);
  const posts = useQuery({ queryKey: KEY, queryFn: () => endpoints.posts() });
  const overview = useQuery({ queryKey: ["overview"], queryFn: endpoints.overview, staleTime: 60_000 });
  const indices = overview.data?.indices ?? [];
  const nifty = indices.find((i) => i.symbol === "NIFTY50");
  const sectors = indices.filter((i) => SECTORS.has(i.symbol));
  const list = posts.data ?? [];
  const [lead, ...rest] = list;
  const now = overview.data?.time_ist;
  const today = now ? new Date(now).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: IST }) : "";

  return (
    <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }} className="ink-page mx-auto w-full max-w-[1200px] px-4 pb-12 pt-6 font-plex text-ink-text md:px-10">
      <motion.header variants={rise} className="border-b-2 border-ink-text pb-3 text-center">
        <h1 className="font-paper text-[40px] leading-none md:text-[64px]">The TradeLab Daily</h1>
        <p className="mt-2 flex justify-between border-t border-ink-line pt-2 text-[11px] uppercase tracking-[0.14em] text-ink-muted">
          <span>{today}</span>
          <span>
            {list.length} {list.length === 1 ? "post" : "posts"}
          </span>
        </p>
      </motion.header>

      <motion.div variants={rise} className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <p className="font-paper text-2xl italic text-ink-dim md:text-3xl">{headline(nifty, sectors)}</p>
        {!writing && (
          <button type="button" className={btnSolid} onClick={() => setWriting(true)}>
            Write a post
          </button>
        )}
      </motion.div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_300px]">
        <div className="grid content-start gap-6">
          <AnimatePresence>
            {writing && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                <PostForm onDone={() => setWriting(false)} />
              </motion.div>
            )}
          </AnimatePresence>
          {posts.error && <p className="text-sm text-ink-warn">{(posts.error as Error).message}</p>}
          {posts.isLoading && <div className="h-40 animate-pulse rounded-[10px] bg-ink-soft" />}
          {posts.data && list.length === 0 && <p className="py-8 text-center font-paper text-xl text-ink-muted">No posts yet.</p>}
          {lead && <PostCard key={lead.id} post={lead} lead />}
          {rest.length > 0 && (
            <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
              {rest.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </div>
          )}
        </div>
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <DayInNumbers />
        </aside>
      </div>
    </motion.div>
  );
}
