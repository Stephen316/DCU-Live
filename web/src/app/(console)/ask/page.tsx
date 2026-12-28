import { Ask } from "./chat";

export default function AskPage() {
  return (
    <>
      <div className="head">
        <h1>Ask</h1>
        <p>
          Upload a CSV with Student ID or First Name and Surname, plus Group or Team.
          Leave the message blank to import without AI. Review the list before accepting.
        </p>
        {!process.env.MISTRAL_API_KEY && <p>AI requests are unavailable. CSV imports still work.</p>}
      </div>
      <Ask />
    </>
  );
}
