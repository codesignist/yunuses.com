import LabExitLink from "components/atoms/LabExitLink";
import { experimentMetadata } from "../experimentMetadata";
import ExperimentSchemas from "../ExperimentSchemas";
import Globe from "./Globe";

export const metadata = experimentMetadata("globe");

export default function GlobePage() {
  return (
    <main id="main" data-lab-stage="theme" className="fixed inset-0 bg-bg">
      <ExperimentSchemas slug="globe" />
      <LabExitLink tone="theme" />

      <Globe />
    </main>
  );
}
