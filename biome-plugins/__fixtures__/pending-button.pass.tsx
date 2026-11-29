export const Pass = () => (
  <>
    <PendingButton pending={isPending}>Save</PendingButton>
    <Button disabled={isOpen}>Save</Button>
    <Input disabled={isPending} />
  </>
);
