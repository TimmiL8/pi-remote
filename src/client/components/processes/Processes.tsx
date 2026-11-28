import { useState } from "react";
import { getJobWizard, startJob } from "../../api";
import Hub, { type Tool } from "./Hub";
import JobDetail from "./jobs/JobDetail";
import ProcessDetail from "./ProcessDetail";
import Files from "./tools/Files";
import Games from "./tools/Games";
import Hardware from "./tools/Hardware";
import Network from "./tools/Network";
import Wizard from "./Wizard";
import type { JobType } from "../../../shared/types";
import "./Processes.css";
import "./Hub.css";

type View =
  | { kind: "hub" }
  | { kind: "process"; id: string }
  | { kind: "job"; id: string }
  | { kind: "tool"; tool: Tool };

interface WizardRequest {
  type: JobType;
  initialValues?: Record<string, string>;
}

export default function Processes({ onError }: { onError: (err: unknown) => void }) {
  const [view, setView] = useState<View>({ kind: "hub" });
  const [wizard, setWizard] = useState<WizardRequest | null>(null);
  const back = () => setView({ kind: "hub" });

  async function startTask(type: JobType, initialValues?: Record<string, string>) {
    if (!type.instant) {
      setWizard({ type, initialValues });
      return;
    }
    // No options to choose (e.g. speed test): start right away and show it.
    const result = await startJob(type.id, {}).catch((err) => {
      onError(err);
      return null;
    });
    if (result?.ok) setView({ kind: "job", id: result.output });
  }

  /** Files → "Convert…" opens the Convert wizard with the file already picked. */
  function convertFile(values: Record<string, string>) {
    setWizard({
      type: { id: "convert", name: "Convert", icon: "🔄", color: "#8e4ec6", description: "", instant: false, lastHeadline: null },
      initialValues: values,
    });
  }

  let page;
  switch (view.kind) {
    case "process":
      page = <ProcessDetail id={view.id} onBack={back} onError={onError} />;
      break;
    case "job":
      page = <JobDetail id={view.id} onBack={back} onError={onError} />;
      break;
    case "tool":
      page = {
        games: <Games onBack={back} onError={onError} />,
        hardware: <Hardware onBack={back} onError={onError} />,
        network: <Network onBack={back} onError={onError} />,
        files: <Files onBack={back} onConvert={convertFile} onError={onError} />,
      }[view.tool];
      break;
    default:
      page = (
        <Hub
          onOpenProcess={(id) => setView({ kind: "process", id })}
          onOpenJob={(id) => setView({ kind: "job", id })}
          onStartJob={(type) => startTask(type)}
          onOpenTool={(tool) => setView({ kind: "tool", tool })}
          onError={onError}
        />
      );
  }

  return (
    <>
      {page}
      {wizard && (
        <Wizard
          title={wizard.type.name}
          icon={wizard.type.icon}
          color={wizard.type.color}
          load={() => getJobWizard(wizard.type.id)}
          submit={(values) => startJob(wizard.type.id, values)}
          initialValues={wizard.initialValues}
          onClose={() => setWizard(null)}
          onDone={(result) => {
            setWizard(null);
            setView({ kind: "job", id: result.output });
          }}
          onError={onError}
        />
      )}
    </>
  );
}
