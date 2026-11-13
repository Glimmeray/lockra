// Confirm protected password operations with the notebook's master password.
import { errorText } from "@lockra/shared";
import {
  Button,
  Dialog,
  PasswordField,
  type Proof,
  type Verify,
  type VerifyAction,
  useT,
} from "@lockra/ui";
import {
  type ReactNode,
  type SubmitEvent,
  createContext,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
} from "react";
import { useSubmit } from "../../app/dispatch";

interface Request {
  action: VerifyAction;
  name: string;
  /** Runs the command with `proof`; its answer settles the verification. Its error is thrown, for
   *  the dialog to show. */
  attempt: (proof: Proof) => Promise<void>;
  cancel: () => void;
}

const VerifyContext = createContext<Verify | undefined>(undefined);

/** Holds the one verification dialog of the window. */
export function VerifyProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef<Request | null>(null);
  const verify = useCallback<Verify>(
    (action, name, run) =>
      new Promise((resolve) => {
        // A second request while one is open: the first is cancelled.
        pending.current?.cancel();
        const finish = () => {
          pending.current = null;
          setRequest(null);
        };
        const next: Request = {
          action,
          name,
          attempt: (proof) =>
            run(proof).then((answer) => {
              finish();
              resolve(answer);
            }),
          cancel: () => {
            finish();
            resolve(undefined);
          },
        };
        pending.current = next;
        setRequest(next);
      }),
    [],
  );
  return (
    <VerifyContext.Provider value={verify}>
      {children}
      {request !== null && <VerifyDialog request={request} />}
    </VerifyContext.Provider>
  );
}

/** Ask the user to prove it is them, then run `run` with the proof; its answer, or `undefined`
 *  when the user cancelled. */
export function useVerify(): Verify {
  const verify = useContext(VerifyContext);
  if (verify === undefined) throw new Error("useVerify outside <VerifyProvider>");
  return verify;
}

function VerifyDialog({ request }: { request: Request }) {
  const t = useT();
  const formId = useId();
  const [password, setPassword] = useState("");
  const submit = useSubmit();
  const action = t(`item.verify.action.${request.action}`);
  const ask = async (proof: Proof) => {
    await submit.run(() => request.attempt(proof));
    setPassword("");
  };
  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (password === "") return;
    await ask({ password });
  };
  return (
    <Dialog
      open
      title={t("item.verify.title")}
      onClose={request.cancel}
      width={440}
      actions={
        <>
          <Button variant="ghost" onClick={request.cancel}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form={formId}
            loading={submit.busy}
            disabled={password === ""}
            data-testid="verify-submit">
            {action}
          </Button>
        </>
      }>
      <form
        id={formId}
        onSubmit={(e) => void onSubmit(e)}
        className="flex flex-col gap-3"
        data-testid="verify-dialog">
        <p>
          {t("item.verify.promptPassword", {
            action,
            name: request.name,
          })}
        </p>
        <PasswordField
          label={t("sync.masterPassword")}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          error={
            submit.error === undefined ? undefined : errorText(t, submit.error)
          }
          data-autofocus
        />
      </form>
    </Dialog>
  );
}
