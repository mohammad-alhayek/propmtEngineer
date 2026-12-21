import { PlannedPage } from '../components/PlannedPage';

export default function Comparison() {
  return (
    <PlannedPage
      title="Prompt Comparison"
      description="Compare two prompts side by side using identical model settings."
      phase={6}
      icon="comparison"
      features={[
        'Quick comparison by default; optional benchmark of 1, 3, or 5 runs',
        'Planned request count shown and confirmed before benchmarking',
        'Percentage differences and simple local validation checks',
        'Optional AI evaluation, labelled as subjective',
      ]}
    />
  );
}
