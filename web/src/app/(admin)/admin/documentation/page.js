import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, Info } from "lucide-react";
import { Button } from "@/components/shared";
import { AdminSkeleton } from "@/components/features/admin";
import { GuideImage } from "@/components/features/admin/documentation/GuideImage";
import { TopicIndex } from "@/components/features/admin/documentation/TopicIndex";
import { getGuide } from "@/lib/admin-documentation/guide";
import { requireRouteAccess } from "@/lib/dal/session";

export const metadata = { title: "Admin documentation" };

function Article({ topic, index }) {
  const position = index.findIndex(item => item.id === topic.id);
  const previous = index[position - 1];
  const next = index[position + 1];
  const sections = [
    ["steps", "How to use it"],
    ["reference", "Controls and options"],
    ...(topic.images.length ? [["screenshots", "Screenshots"]] : []),
  ];
  return (
    <article className="min-w-0 max-w-3xl space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-muted">{topic.group}{topic.panel && " / " + topic.panel}</p>
          {topic.href && <Button href={topic.href} variant="secondary" prefetch={false}>
            Open panel <ArrowUpRight size={16} aria-hidden="true" />
          </Button>}
        </div>
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{topic.title}</h2>
        <p className="max-w-prose text-base leading-7">{topic.purpose}</p>
        <div className="border-l-2 border-accent pl-4 text-sm leading-6 text-muted">
          <h3 className="font-bold text-foreground">Who can use this</h3>
          <p>{topic.access}</p>
          {topic.assignments?.length > 1 && <p>Available venues include {topic.assignments.map(entry => entry.venueName).join(", ")}.</p>}
        </div>
      </header>
      <nav aria-label="On this page" className="flex flex-wrap gap-x-5 gap-y-1 border-y border-line py-2">
        {sections.map(([id, label]) => <a key={id} href={"#" + id} className="py-2 text-sm font-semibold text-accent hover:underline">{label}</a>)}
      </nav>
      <section className="space-y-3">
        <h3 id="steps" className="text-lg font-bold">How to use it</h3>
        <ol className="max-w-prose list-decimal space-y-3 pl-6 leading-7 marker:font-bold marker:text-accent">
          {topic.steps.map(step => <li key={step} className="pl-2">{step}</li>)}
        </ol>
      </section>
      <section className="space-y-3">
        <h3 id="reference" className="text-lg font-bold">Controls and options</h3>
        <dl className="divide-y divide-line border-y border-line">
          {topic.fields.map(([key, value]) => (
            <div key={key} className="grid gap-1 py-3 text-sm leading-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-5">
              <dt className="font-semibold">{key}</dt>
              <dd className="text-muted">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {topic.note && <div className="flex gap-3 rounded-xl bg-surface-soft p-4 text-sm leading-6">
        <Info size={19} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <p>{topic.note}</p>
      </div>}
      {topic.images.length > 0 && <section className="space-y-5">
        <h3 id="screenshots" className="text-lg font-bold">Screenshots</h3>
        {topic.images.map(image => <GuideImage key={image.id} image={image} />)}
      </section>}
      <nav aria-label="Adjacent topics" className="flex flex-wrap justify-between gap-3 border-t border-line pt-4">
        {previous && <Button variant="ghost" href={"/admin/documentation?topic=" + previous.id} prefetch={false}>
          <ArrowLeft size={16} aria-hidden="true" />{previous.title}</Button>}
        {next && <Button variant="ghost" href={"/admin/documentation?topic=" + next.id} className="ml-auto" prefetch={false}>
          {next.title}<ArrowRight size={16} aria-hidden="true" /></Button>}
      </nav>
    </article>
  );
}

async function GuideContent({ searchParams }) {
  const session = await requireRouteAccess("/admin/documentation");
  const [{ index, article }, params] = await Promise.all([getGuide(session), searchParams]);
  if (!index.length) notFound();
  const current = params.topic === undefined ? "navigation" : params.topic;
  const topic = article(current);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <h1 className="text-xl font-bold sm:text-2xl">
        <Link href="/admin/documentation">Admin documentation</Link>
      </h1>
      <div className="grid min-w-0 gap-7 xl:grid-cols-[17rem_minmax(0,1fr)] xl:gap-10 xl:items-start">
        <TopicIndex key={topic?.id} index={index} current={topic?.id} />
        {topic ? <Article topic={topic} index={index} /> : (
          <div role="status" className="space-y-4">
            <h2 className="text-xl font-bold">Topic unavailable</h2>
            <p className="text-muted">Choose a topic from the list for your current access.</p>
            <Button href="/admin/documentation">Return to documentation</Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminDocumentationPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><GuideContent searchParams={searchParams} /></Suspense>;
}
