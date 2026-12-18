// Registration settings for the webinar95 Oxford debate.
// The page itself doesn't load this file. The registration worker reads it at deploy time,
// so the Zoom event, questions and consent wording are controlled here, not by the browser.
window.WEBINAR_CONFIG = {
  event: {
    id: 'fhJJyAuAQdCLBi7KVdD3rg',
    ticket_type_id: 'u0cBu40QQ9qz0cVBFS9DnA',
    registration_source: 'Impatient debate',
    consent_question: 'This event is run by Impatient and by signing up you give us permission to send you relevant marketing. We are careful with your data and you can unsubscribe at any time.',
    questions: [
      {
        field: 'opening_position',
        title: 'Before the debate begins, where do you stand on the motion: “Pharma fulfils its duty to patients by putting commercial performance first”?',
        options: ['For the motion', 'Against the motion', 'Undecided'],
      },
      {
        field: 'industry_prediction',
        title: 'How do you expect the majority of people working in pharma to vote?',
        options: ['For the motion', 'Against the motion', 'Too close to call'],
      },
    ],
  },
};
