import LabExitLink from "components/atoms/LabExitLink";
import { experimentMetadata } from "../experimentMetadata";
import ExperimentSchemas from "../ExperimentSchemas";
import Saat from "./Saat";

export const metadata = experimentMetadata("3d-saat");

export default function SaatPage() {
  return (
    <main id="main" data-lab-stage="theme" className="fixed inset-0 bg-bg">
      <ExperimentSchemas slug="3d-saat" />
      <LabExitLink tone="theme" />

      <Saat />
    </main>
  );
}
