export function FormHoneypot() {
  return (
    <input
      type="text"
      name="maevelleFax"
      aria-hidden="true"
      tabIndex={-1}
      autoComplete="off"
      className="hidden"
      maxLength={160}
    />
  );
}

export function readFormHoneypot(form: HTMLFormElement) {
  return String(new FormData(form).get('maevelleFax') ?? '');
}
