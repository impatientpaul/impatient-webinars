// Zoom's Events reference names choices `options`, but the live single-session
// API accepts and returns `answers`. Supply both and verify the saved choices.
export function questionChoices(question) {
  return Array.isArray(question.answers) ? question.answers : question.options || [];
}

export function questionPayload(form) {
  return {
    ...form,
    custom_questions: form.custom_questions.map(question => {
      const choices = questionChoices(question);
      return choices.length ? {...question, options: choices, answers: choices} : question;
    })
  };
}

export function questionsMatch(wanted, actual) {
  return wanted.custom_questions.every(question => {
    const saved = (actual.custom_questions || []).find(item => item.title === question.title);
    if (!saved || saved.type !== question.type || !!saved.required !== !!question.required) return false;
    const expected = questionChoices(question), received = questionChoices(saved);
    return expected.length === received.length && expected.every((choice, index) => choice === received[index]);
  });
}
