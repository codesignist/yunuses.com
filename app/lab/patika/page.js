import LabExitLink from "components/atoms/LabExitLink";
import { experimentMetadata } from "../experimentMetadata";
import ExperimentSchemas from "../ExperimentSchemas";
import Patika from "./Patika";

export const metadata = experimentMetadata("patika");

export default function PatikaPage() {
  return (
    <main id="main" data-lab-stage className="fixed inset-0 bg-[#07080b]">
      <ExperimentSchemas slug="patika" />
      <LabExitLink />

      <Patika />
    </main>
  );
}
