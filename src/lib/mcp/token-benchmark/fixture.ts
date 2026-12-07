import { TestRepository } from '@/test/test-repository';
import { McpToolService } from '../tools';

const THERMO_LECTURE_1 = `# Lecture 1 — Systems and the Zeroth Law

A **thermodynamic system** is the part of the universe we choose to study; everything else is the surroundings. The boundary can be real or imaginary, fixed or moving.

## Kinds of systems
- **Open**: exchanges both energy and matter with the surroundings (a boiling pot without a lid).
- **Closed**: exchanges energy but not matter (a sealed piston).
- **Isolated**: exchanges neither (an ideal thermos).

## State variables
Pressure, volume, temperature, and internal energy describe the *state* of a system. They are path-independent: the change in a state variable depends only on the initial and final states, not on how the system got there. Heat and work are **not** state variables — they describe energy in transit.

## Zeroth law
If A is in thermal equilibrium with C, and B is in thermal equilibrium with C, then A and B are in thermal equilibrium with each other. This is what makes thermometers meaningful: C is the thermometer.

> Prof. Lin: "The zeroth law was named last but is logically first — you cannot define temperature without it."
`;

const THERMO_LECTURE_2 = `# Lecture 2 — First and Second Laws

## First law
Energy is conserved: ΔU = Q − W, where Q is heat added to the system and W is work done by the system. For a cyclic process ΔU = 0, so the net heat in equals the net work out.

### Common processes
| Process | Held constant | Consequence |
|---|---|---|
| Isothermal | T | ΔU = 0 for an ideal gas, so Q = W |
| Adiabatic | Q = 0 | ΔU = −W |
| Isochoric | V | W = 0, so ΔU = Q |
| Isobaric | P | W = PΔV |

## Second law
Heat flows spontaneously from hot to cold, never the reverse. Equivalently, no engine operating in a cycle can convert heat entirely into work.

The entropyy of an isolated system never decreases: ΔS ≥ 0. Equality holds only for reversible processes, which are idealizations.

## Carnot efficiency
The maximum efficiency of any heat engine running between reservoirs at T_h and T_c is η = 1 − T_c / T_h. Real engines fall short because of friction, finite-rate heat transfer, and turbulence.

**Exam tip:** temperatures in the Carnot formula must be in kelvin.
`;

const THERMO_LECTURE_3 = `# Lecture 3 — Entropy and Free Energy

Entropy can be defined statistically as S = k_B ln Ω, where Ω is the number of microstates consistent with the macrostate. More microstates means higher entropy.

## Gibbs free energy
G = H − TS. At constant temperature and pressure, a process is spontaneous when ΔG < 0. This is the criterion chemists use most, because lab reactions usually run open to the atmosphere.

## Worked example
Ice melting at 25 °C: ΔH > 0 (absorbs heat) but ΔS > 0 (liquid is more disordered). At 298 K the TΔS term wins, so ΔG < 0 and ice melts. Below 273 K the enthalpy term wins and water freezes.

## Questions for office hours
1. Why is the third law needed if entropy differences are all we measure?
2. How does the statistical definition reduce to dQ_rev / T?
`;

const QUANTUM_NOTES = `# Quantum Mechanics — Week 1

The state of a particle is a wavefunction ψ(x, t); |ψ|² is a probability density. Observables are Hermitian operators, and measurement collapses the state onto an eigenstate of the measured operator.

## Uncertainty
Δx Δp ≥ ħ/2. This is not a limit of our instruments but a property of the state itself.

## Particle in a box
Energy levels are E_n = n²π²ħ² / (2mL²). The ground state energy is nonzero — the particle can never be at rest.
`;

const ATLAS_MEETING_OCT = `# Atlas sync — Oct 14

Attendees: Maria, Dev, Priya, me

## Updates
- Ingestion pipeline is live in staging; p95 latency 420 ms, target is 300 ms.
- Priya finished the schema migration plan. Needs review from the data team before we run it.
- Design review for the dashboard moved to next week.

## Decisions
- We will ship the CSV importer before the API connector.
- Freeze scope for v1 on Nov 1.

## Action items
- Dev: profile the ingestion workers and report the top three hotspots.
- Priya: send the migration plan to the data team.
- Me: draft the v1 announcement.
`;

const ATLAS_MEETING_NOV = `# Atlas sync — Nov 4

Attendees: Maria, Dev, Priya, me

## Updates
- Ingestion p95 is down to 310 ms after Dev's batching change.
- Migration ran cleanly in staging. Production run scheduled for Saturday.
- Vendor shortlist for the hosted queue is down to two options.

## Decisions
- v1 scope is frozen. Anything new goes to the v1.1 list.
- We will pick the queue vendor by Nov 11.

## Action items
- Dev: add alerting for ingestion lag over 5 minutes.
- Priya: run the production migration and post the checklist.
- Me: update the roadmap with the v1.1 list.
`;

const ATLAS_ROADMAP = `# Atlas roadmap

See [[Project Atlas]] for meeting notes and decisions.

## v1 (Dec)
- CSV importer
- Dashboard with saved views
- Ingestion p95 under 300 ms

## v1.1 (Q1)
- API connector
- Hosted queue migration
- Per-team permissions
`;

const READING_LIST = `# Reading list

## In progress
- *The Design of Everyday Things* — Don Norman. Chapter 4 on constraints is the best part so far.
- *Thinking in Systems* — Donella Meadows.

## Up next
- *A Philosophy of Software Design* — John Ousterhout
- *The Making of the Atomic Bomb* — Richard Rhodes

## Finished this year
- *Project Hail Mary* — Andy Weir. Great fun; the physics is mostly plausible.
- *Deep Work* — Cal Newport
`;

const RECIPES = `# Weeknight recipes

## Miso salmon
Whisk 2 tbsp white miso, 1 tbsp mirin, 1 tbsp honey. Brush on salmon, broil 8 minutes. Serve with rice and charred broccoli.

## Lemon chickpea pasta
Sauté garlic in olive oil, add a can of chickpeas and chili flakes, toss with pasta, lemon zest, parmesan, and pasta water.
`;

export interface BenchmarkVault {
  repository: TestRepository;
  service: McpToolService;
}

let vaultCounter = 0;

/** A small but realistically shaped vault, built through the tools themselves so it matches what agents see. */
export async function createBenchmarkVault(): Promise<BenchmarkVault> {
  vaultCounter += 1;
  const repository = new TestRepository(
    `repositories/mcp-token-benchmark-${vaultCounter}`,
  );
  await repository.initialize();
  const service = new McpToolService({
    repository,
    allowDirectWrites: () => true,
  });
  const call = async <T>(tool: string, args: unknown) =>
    (await service.callTool(tool, args)) as T;

  const folder = async (name: string) =>
    (await call<{ id: string }>('create_folder', { name })).id;
  const note = async (
    title: string,
    parentId: string,
    frames: string[],
    tags: string[],
  ) => {
    const created = await call<{ note: { id: string } }>('create_note', {
      title,
      parentId,
      markdown: frames[0],
    });
    const noteId = created.note.id;
    for (const markdown of frames.slice(1)) {
      await call('create_page_frame', { noteId, markdown });
    }
    await call('edit_tags', { nodeId: noteId, set: tags });
    return noteId;
  };

  const physics = await folder('Physics');
  const projects = await folder('Projects');
  const personal = await folder('Personal');

  const thermo = await note(
    'Thermodynamics lectures',
    physics,
    [THERMO_LECTURE_1, THERMO_LECTURE_2, THERMO_LECTURE_3],
    ['course/physics', 'course/physics/thermo'],
  );
  await call('create_latex', {
    noteId: thermo,
    latex: '\\eta = 1 - \\frac{T_c}{T_h}',
    x: 760,
    y: 1200,
  });
  await call('create_canvas_text', {
    noteId: thermo,
    text: 'Memorize for the midterm!',
    x: 760,
    y: 1140,
    width: 260,
  });
  await note('Quantum mechanics', physics, [QUANTUM_NOTES], ['course/physics']);
  await note(
    'Project Atlas',
    projects,
    [ATLAS_MEETING_OCT, ATLAS_MEETING_NOV],
    ['project/atlas', 'work'],
  );
  await note('Atlas roadmap', projects, [ATLAS_ROADMAP], ['project/atlas']);
  await note('Reading list', personal, [READING_LIST], ['personal']);
  await note('Recipes', personal, [RECIPES], ['personal']);

  return { repository, service };
}
