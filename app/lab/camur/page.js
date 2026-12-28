import LabExitLink from "components/atoms/LabExitLink";
import { experimentMetadata } from "../experimentMetadata";
import ExperimentSchemas from "../ExperimentSchemas";
import Camur from "./Camur";

export const metadata = experimentMetadata("camur");

export default function CamurPage() {
  return (
    <main id="main" data-lab-stage className="fixed inset-0 bg-[#07080b]">
      <ExperimentSchemas slug="camur" />
      <LabExitLink />

      <Camur />
    </main>
  );
}
