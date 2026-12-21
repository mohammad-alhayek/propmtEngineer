import { PlannedPage } from '../components/PlannedPage';

export default function PromptBuilder() {
  return (
    <PlannedPage
      title="Prompt Builder"
      description="Assemble structured prompts from named fields and see the result live."
      phase={5}
      icon="builder"
      features={[
        'Role, task, context, requirements, constraints, output format, examples, tone',
        'Live preview with an approximate local token estimate',
        'Save to Library, copy, or send to Playground / Comparison',
        'Optional "Enhance with AI" (explicit click only)',
      ]}
    />
  );
}
