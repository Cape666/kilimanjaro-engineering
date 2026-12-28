
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { CtaBanner, Section } from "@/components/site/Bits";
import motorImage from "@/assets/electric motor.webp.webp";
import { formatDate, getPost } from "@/data/posts";

const articleUrl = (slug: string) =>
  `https://kilimanjaroengineering.com/blog/${slug}`;

function sectionAnchorId(heading: string) {
  return `article-section-${heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

export const Route = createFileRoute("/blog/$slug")({
  loader: ({ params }) => {
    const post = getPost(params.slug);
    if (!post) throw notFound();
    return { post };
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: "Article not found | Kilimanjaro Engineering" },
          { name: "description", content: "This article is unavailable." },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    const { post } = loaderData;
    const canonicalUrl = articleUrl(post.slug);

    return {
      meta: [
        { title: post.seoTitle ?? `${post.title} | Kilimanjaro Engineering` },
        { name: "description", content: post.excerpt },
        { name: "keywords", content: post.keywords?.join(", ") ?? "" },
        { property: "og:title", content: post.seoTitle ?? post.title },
        { property: "og:description", content: post.excerpt },
        { property: "og:type", content: "article" },
        { property: "og:url", content: canonicalUrl },
        { name: "twitter:title", content: post.seoTitle ?? post.title },
        { name: "twitter:description", content: post.excerpt },
        { name: "twitter:card", content: "summary_large_image" },
      ],
      links: [{ rel: "canonical", href: canonicalUrl }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: post.title,
            description: post.excerpt,
            datePublished: post.date,
            dateModified: post.date,
            mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
            author: { "@type": "Organization", name: "Kilimanjaro Engineering" },
            publisher: { "@type": "Organization", name: "Kilimanjaro Engineering" },
          }),
        },
      ],
    };
  },
  component: BlogPost,
});

function BlogPost() {
  const { post } = Route.useLoaderData();

  return (
    <>
      <section className="bg-primary py-16 md:py-20">
        <div className="container-page">
          <p className="eyebrow">{post.category}</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-bold text-primary-foreground md:text-4xl">
            {post.title}
          </h1>
          <p className="mt-5 text-xs uppercase tracking-widest text-primary-foreground/60">
            {formatDate(post.date)} · {post.readingTime}
          </p>
        </div>
      </section>

      <Section>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-12">
          <article className="min-w-0 max-w-3xl text-base leading-relaxed text-foreground">
            <img
              src={motorImage}
              alt={post.imageAlt ?? "Industrial electric motor"}
              className="mb-8 aspect-[16/7] w-full object-cover"
            />
            <div className="space-y-5">
              {post.introduction?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            </div>
            {post.sections?.map((section) => (
              <section
                key={section.heading}
                id={sectionAnchorId(section.heading)}
                className="mt-10 scroll-mt-24"
              >
                <h2 className="mb-4 text-xl font-bold">{section.heading}</h2>
                <div className="space-y-4">
                  {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                  {section.bullets && (
                    <ul className="list-disc space-y-2 pl-6">
                      {section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
                    </ul>
                  )}
                  {section.subsections?.map((subsection) => (
                    <div key={subsection.heading} className="mt-6">
                      <h3 className="mb-3 text-lg font-semibold">{subsection.heading}</h3>
                      <div className="space-y-4">
                        {subsection.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
            {post.body?.map((paragraph) => <p key={paragraph} className="mt-5">{paragraph}</p>)}
          </article>
          <aside className="space-y-6">
            <CtaBanner />
          </aside>
        </div>
      </Section>
    </>
  );
}