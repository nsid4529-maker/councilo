import {createCasePreparationSaves} from '../../dist/case-preparation-saves.js';

// The legacy app integration harnesses exercise the extracted production controller
// against their mutable VM workspace and real commitJourneyWorkspace implementation.
export function installCasePreparationSaves(runtime, clocks = {}) {
  runtime.casePreparationSaves = createCasePreparationSaves(
    () => ({
      ...runtime,
      account: () => runtime.state.accounts[runtime.state.council],
      residentReady: runtime.residentReady || (() => true)
    }),
    {
      ...(runtime.ombudsmanToday ? {ombudsmanDay: runtime.ombudsmanToday} : {}),
      ...clocks
    }
  );
}
