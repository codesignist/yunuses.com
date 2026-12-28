import LabExitLink from "components/atoms/LabExitLink";
import { experimentMetadata } from "../experimentMetadata";
import ExperimentSchemas from "../ExperimentSchemas";
import Physarum from "./Physarum";

export const metadata = experimentMetadata("physarum");

export default function PhysarumPage() {
  return (
    <main id="main" data-lab-stage className="fixed inset-0 bg-[#07080b]">
      <ExperimentSchemas slug="physarum" />
      <LabExitLink />

      <Physarum />
    </main>
  );
}
