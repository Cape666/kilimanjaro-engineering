import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Zap, Cog, PackageSearch, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import heroImg from "@/assets/hero-industrial.jpg";
import mechanicalPumpImg from "@/assets/mechanical-pump.webp.webp";
import vogelsang2Img from "@/assets/vogelsang-2.webp.webp";
import wegImg from "@/assets/weg_11zon.webp";
import impellerImg from "@/assets/impeller.webp.webp";
import electrical1Img from "@/assets/electrical-1.webp.webp";
import electrical2Img from "@/assets/electrical-2.webp.webp";
import sealHousingImg from "@/assets/seal-housing.webp.webp";
import { CtaBanner, Section, SectionHeading } from "@/components/site/Bits";

const title = "Source the Right Industrial Solution";
const description =
  "Kilimanjaro helps industrial customers source the right products, services and technical solutions by working with qualified suppliers and service providers.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: `${title} | Kilimanjaro Engineering` },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
  component: Home,
});

const areas = [
  {
    icon: Zap,
    title: "Electrical",
    text: "Electrical products and technical solutions for industrial requirements — electric motors, alternators, testing, maintenance and related equipment.",
  },
  {
    icon: Cog,
    title: "Mechanical",
    text: "Mechanical products and technical solutions for industrial requirements — pumps, bearings, seals, couplings, gearboxes, alignment and maintenance.",
  },
  {
    icon: PackageSearch,
    title: "Industrial Support",
    text: "Industrial equipment, spare parts, maintenance support, repair services and other technical requirements.",
  },
];

const industries = [
  "Mining",
  "Manufacturing",
  "Water & Wastewater",
  "Agriculture",
  "Energy & Power",
  "Food & Beverage",
  "Marine",
  "Industrial Infrastructure",
];

const repServices = [
  "Technical sales",
  "Market development",
  "Customer acquisition",
  "Lead generation",
  "Product representation",
  "Distributor development",
];

function PhotoCarousel({
  images,
  label,
  frameClassName = "h-44",
  frameClassNameByIndex,
}: {
  images: { src: string; alt: string; contain?: boolean }[];
  label: string;
  frameClassName?: string;
  frameClassNameByIndex?: Record<number, string>;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const showPrevious = () => {
    setActiveIndex((current) => (current - 1 + images.length) % images.length);
  };

  const showNext = () => {
    setActiveIndex((current) => (current + 1) % images.length);
  };

  useEffect(() => {
    if (paused) {
      return;
    }

    const interval = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % images.length);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [paused, images.length]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    touchStartX.current = touch.clientX;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) {
      return;
    }

    const touch = event.changedTouches[0];
    if (!touch) {
      touchStartX.current = null;
      return;
    }

    const distance = touchStartX.current - touch.clientX;
    if (Math.abs(distance) > 40) {
      distance > 0 ? showNext() : showPrevious();
    }
    touchStartX.current = null;
  };

  return (
    <div
      className={`relative w-full overflow-hidden ${frameClassNameByIndex?.[activeIndex] ?? frameClassName} transition-[height] duration-700 ease-in-out`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      role="region"
      aria-label={label}
    >
      <div
        className="flex h-full transition-transform duration-700 ease-in-out"
        style={{ transform: `translateX(-${activeIndex * 100}%)` }}
      >
        {images.map((image) => (
          <img
            key={image.src}
            src={image.src}
            alt={image.alt}
            loading="lazy"
            width={4000}
            height={1800}
            className={`h-full w-full shrink-0 object-center ${image.contain ? "bg-primary object-contain" : "object-cover"}`}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={showPrevious}
        className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-primary/75 text-primary-foreground shadow-card transition-colors hover:bg-primary"
        aria-label={`Previous ${label}`}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={showNext}
        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-primary/75 text-primary-foreground shadow-card transition-colors hover:bg-primary"
        aria-label={`Next ${label}`}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

function MechanicalCarousel() {
  return (
    <PhotoCarousel
      label="Mechanical photographs"
      frameClassNameByIndex={{ 0: "aspect-[20/9]", 1: "aspect-[16/9]" }}
      images={[
        { src: mechanicalPumpImg, alt: "Multistage pump", contain: true },
        { src: vogelsang2Img, alt: "Vogelsang 2 pump" },
      ]}
    />
  );
}

function ElectricalCarousel() {
  return (
    <PhotoCarousel
      label="Electrical photographs"
      frameClassName="aspect-[20/9]"
      images={[
        { src: electrical1Img, alt: "Electrical equipment 1", contain: true },
        { src: electrical2Img, alt: "Electrical equipment 2", contain: true },
      ]}
    />
  );
}

function IndustrialCarousel() {
  return (
    <PhotoCarousel
      label="Industrial Support photographs"
      frameClassName="aspect-[16/9]"
      images={[
        { src: impellerImg, alt: "Pump impeller" },
        { src: sealHousingImg, alt: "Pump seal housing" },
        { src: wegImg, alt: "WEG motor", contain: true },
      ]}
    />
  );
}

function Home() {
  return (
    <>
      <section className="relative bg-primary">
        <img
          src={heroImg}
          fetchPriority="high"
          alt="Industrial electric motor and pump set being inspected by an engineer"
          width={1920}
          height={1088}
          className="absolute inset-0 h-full w-full object-cover opacity-60"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-hero-gradient" />
        <div className="container-page relative py-24 md:py-32">
          <p className="eyebrow">Electrical • Mechanical • Industrial Solutions</p>
          <h1 className="mt-4 max-w-4xl text-4xl font-bold leading-tight text-primary-foreground md:text-6xl">
            Source the Right Industrial Solution
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-offwhite">
            Kilimanjaro helps industrial customers find and source the right electrical, mechanical
            and industrial products, services and technical solutions.
          </p>
          <p className="mt-3 max-w-2xl text-lg text-offwhite">
            Tell us what you need. We help identify suitable options, obtain pricing and coordinate
            the solution.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/contact"
              className="btn-gold px-7 py-3.5 text-center font-display text-sm font-bold uppercase tracking-widest "
            >
              Request a Quote
            </Link>
            <Link
              to="/technical-sales"
              className="btn-gold px-7 py-3.5 text-center font-display text-sm font-bold uppercase tracking-widest"
            >
              Become a Partner
            </Link>
          </div>
        </div>
      </section>

      <Section>
        <SectionHeading
          eyebrow="What We Do"
          title="Have an Industrial Requirement? Start With Us."
          intro="From a specific component to a complete equipment requirement, Kilimanjaro helps you identify, source and coordinate the right solution."
        />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {areas.map((area) => (
            <article key={area.title} className="border border-t-2 border-border border-t-accent bg-card shadow-card">
              {area.title === "Electrical" ? (
                <ElectricalCarousel />
              ) : area.title === "Mechanical" ? (
                <MechanicalCarousel />
              ) : area.title === "Industrial Support" ? (
                <IndustrialCarousel />
              ) : null}
              <div className="p-6">
                <area.icon className="h-6 w-6 text-brand" strokeWidth={1.75} />
                <h3 className="mt-4 text-lg font-bold">{area.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{area.text}</p>
              </div>
            </article>
          ))}
        </div>
        <Link
          to="/services"
          className="mt-9 inline-flex items-center gap-2 font-display text-sm font-bold uppercase tracking-widest text-soft hover:text-olive-gold"
        >
          View all services <ArrowRight className="h-4 w-4" />
        </Link>
      </Section>

      <Section muted>
        <SectionHeading
          eyebrow="Industries"
          title="Built for demanding industrial environments"
          intro="We support procurement, maintenance and operations teams across industries where equipment reliability, availability and timely sourcing matter."
        />
        <div className="mt-10 grid grid-cols-2 gap-px bg-border md:grid-cols-4">
          {industries.map((industry) => (
            <div key={industry} className="bg-background p-6">
              <span className="font-display text-sm font-bold text-primary">{industry}</span>
            </div>
          ))}
        </div>
        <Link
          to="/industries"
          className="mt-9 inline-flex items-center gap-2 font-display text-sm font-bold uppercase tracking-widest text-soft hover:text-olive-gold"
        >
          Explore industries <ArrowRight className="h-4 w-4" />
        </Link>
      </Section>

      <Section dark>
        <div className="grid items-start gap-12 lg:grid-cols-2">
          <div>
            <SectionHeading
              eyebrow="For Suppliers, Service Providers & Manufacturers"
              dark
              title="A Channel to Industrial Customers"
              intro="Kilimanjaro helps manufacturers, OEMs, suppliers and technical service providers identify industrial opportunities, develop customer relationships and support technical-commercial sales across African markets."
            />
            <Link
              to="/technical-sales"
              className="mt-8 inline-block btn-gold px-6 py-3 font-display text-sm font-bold uppercase tracking-widest "
            >
              Become a Partner
            </Link>
          </div>
          <div className="grid gap-px bg-border sm:grid-cols-2">
            {repServices.map((item) => (
              <div key={item} className="bg-surface p-5 text-sm font-medium text-primary">
                {item}
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section muted>
        <SectionHeading
          eyebrow="Why Work With Us?"
          title="One Point of Contact for Your Requirement"
          intro="Kilimanjaro combines technical understanding with commercial sourcing to help identify, quote and coordinate the right solution for your requirement."
        />
        <div className="mt-10 grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Technical expertise", "We review the technical requirement carefully before identifying suitable products or solutions."],
            ["Reliable sourcing", "We focus on suitable products, clear specifications, practical lead times and commercially relevant options."],
            ["Fast response", "We acknowledge enquiries promptly and provide clear information on availability, lead times and next steps where available."],
            ["One point of contact", "We help manage the commercial process from requirement through quotation and coordination. We do not simply refer you elsewhere."],
            ["Honest advice", "If a requested product or solution is unsuitable or unavailable, we will explain the situation and help identify practical alternatives where possible."],
            ["African Market Focus", "We focus on connecting industrial customers and technical businesses with opportunities across African markets."],
          ].map(([heading, text]) => (
            <div key={heading} className="bg-background p-6">
              <h3 className="text-sm font-bold text-primary">{heading}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>
      </Section>

      <CtaBanner text="Tell us what you need. Kilimanjaro will help identify, source and coordinate the right product, service or technical solution for your requirement." />
    </>
  );
}
