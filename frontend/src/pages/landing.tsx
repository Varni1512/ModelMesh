import { LandingArchitecture } from "@/components/landing/landing-architecture";
import { LandingDeveloperExperience } from "@/components/landing/landing-developer-experience";
import { LandingFeatures } from "@/components/landing/landing-features";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { LandingProviders } from "@/components/landing/landing-providers";
import {
  LandingCtaAndFooter,
  LandingFaq,
  LandingWhyModelMesh,
} from "@/components/landing/landing-sections-bottom";

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <LandingNavbar />
      <main>
        <LandingHero />
        <LandingProviders />
        <LandingWhyModelMesh />
        <LandingFeatures />
        <LandingArchitecture />
        <LandingDeveloperExperience />
        <LandingFaq />
      </main>
      <LandingCtaAndFooter />
    </div>
  );
}
