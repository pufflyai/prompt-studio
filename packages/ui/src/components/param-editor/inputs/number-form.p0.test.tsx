import { afterEach, expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { psTheme } from "@/theme";
import { useNumberForm } from "./number-form";
import { TextInput } from "./text-input";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let view: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
});

const render = async (saves: number[]) => {
  let form!: ReturnType<typeof useNumberForm>;
  const Field = (props: { saved: number }) => {
    form = useNumberForm({
      value: props.saved,
      min: 5,
      max: 100,
      delay: 0,
      onCommit: (next) => {
        saves.push(next);
      },
    });
    return null;
  };
  await act(async () => {
    view = create(<Field saved={80} />);
  });
  await act(async () => form.focus());
  return {
    text: () => form.text,
    type: (text: string) => act(async () => form.change(text, Number.parseFloat(text))),
    leave: () => act(async () => form.blur()),
    save: (next: number) => act(async () => view!.update(<Field saved={next} />)),
  };
};

test("clearing a number field saves nothing and leaving it restores the number", async () => {
  const saves: number[] = [];
  const input = await render(saves);
  await input.type("");
  expect(saves).toEqual([]);
  expect(input.text()).toBe("");
  await input.leave();
  expect(saves).toEqual([]);
  expect(input.text()).toBe("80");
});

test("a number outside the range is never saved and becomes the nearest allowed one on leaving", async () => {
  const saves: number[] = [];
  const input = await render(saves);
  await input.type("400");
  expect(saves).toEqual([]);
  expect(input.text()).toBe("400");
  await input.leave();
  expect(saves).toEqual([100]);
  expect(input.text()).toBe("100");
});

test("clearing a field takes back the digits already saved on the way to emptying it", async () => {
  const saves: number[] = [];
  const input = await render(saves);
  await input.type("8");
  await input.save(8);
  await input.type("");
  await input.leave();
  expect(saves).toEqual([8, 80]);
  expect(input.text()).toBe("80");
});

test("a save arriving from elsewhere waits until the person leaves the field", async () => {
  const saves: number[] = [];
  const input = await render(saves);
  await input.type("");
  await input.save(60);
  expect(input.text()).toBe("");
  await input.leave();
  expect(saves).toEqual([]);
  expect(input.text()).toBe("60");
});

test("a rejected text keeps what is being typed and restores the saved text on leaving", async () => {
  const saves: string[] = [];
  const element = (saved: string) => (
    <ChakraProvider value={psTheme}>
      <TextInput
        id="title"
        name="Title"
        description=""
        defaultValue={saved}
        changeDelay={0}
        onChange={(_id, next) => saves.push(next)}
      />
    </ChakraProvider>
  );
  await act(async () => {
    view = create(element("Poster"));
  });
  const field = () => view!.root.findByType("input").props;
  await act(async () => {
    field().onFocus?.({});
    field().onChange({ target: { value: "" } });
  });
  expect(saves).toEqual([""]);
  await act(async () => view!.update(element("")));
  await act(async () => view!.update(element("Poster")));
  expect(field().value).toBe("");
  await act(async () => field().onBlur?.({}));
  expect(field().value).toBe("Poster");
});

test("leaving a text field after its delayed save keeps a newer value", async () => {
  const saves: string[] = [];
  const element = (saved: string) => (
    <ChakraProvider value={psTheme}>
      <TextInput
        id="title"
        name="Title"
        description=""
        defaultValue={saved}
        changeDelay={1}
        onChange={(_id, next) => saves.push(next)}
      />
    </ChakraProvider>
  );
  await act(async () => {
    view = create(element("Poster"));
  });
  const field = () => view!.root.findByType("input").props;
  await act(async () => {
    field().onFocus?.({});
    field().onChange({ target: { value: "Draft" } });
    await Bun.sleep(10);
  });
  expect(saves).toEqual(["Draft"]);
  await act(async () => view!.update(element("Changed elsewhere")));
  await act(async () => field().onBlur?.({}));
  expect(saves).toEqual(["Draft"]);
  expect(field().value).toBe("Changed elsewhere");
});
