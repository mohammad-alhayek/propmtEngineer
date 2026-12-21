import { PlannedPage } from '../components/PlannedPage';

export default function Playground() {
  return (
    <PlannedPage
      title="Playground"
      description="Run a prompt against Gemini and inspect the response with real metrics."
      phase={3}
      icon="playground"
      features={[
        'Separate system and user prompts',
        'Model, temperature, topP, output limit, and thinking settings',
        'Latency from backend timers; token usage from provider metadata',
        'Estimated cost, with N/A whenever data is unavailable',
      ]}
    />
  );
}
