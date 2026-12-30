// Closure-based replacements for the two Emscripten embind helpers in
// soffice.js that build functions from strings with `new Function`.
// They mirror Emscripten's -sDYNAMIC_EXECUTION=0 code path, so LibreOffice
// runs without 'unsafe-eval' in the Content-Security-Policy.
// These functions run inside soffice.js and use its globals.
/* oxlint-disable no-unused-vars */

function craftInvokerFunction(humanName, argTypes, classType, cppInvokerFunc, cppTargetFunc) {
  const argCount = argTypes.length;
  if (argCount < 2) {
    throwBindingError(
      "argTypes array size mismatch! Must at least get return value and 'this' types!",
    );
  }
  const isClassMethodFunc = argTypes[1] !== null && classType !== null;
  const needsDestructorStack = usesDestructorStack(argTypes);
  const returns = argTypes[0].name !== "void";
  const expectedArgCount = argCount - 2;
  const minArgs = getRequiredArgCount(argTypes);

  const invokerFn = function (...args) {
    checkArgCount(args.length, minArgs, expectedArgCount, humanName, throwBindingError);
    const destructors = needsDestructorStack ? [] : null;
    const wired = [cppTargetFunc];
    if (isClassMethodFunc) wired.push(argTypes[1].toWireType(destructors, this));
    for (let i = 0; i < expectedArgCount; ++i) {
      wired.push(argTypes[i + 2].toWireType(destructors, args[i]));
    }
    const rv = cppInvokerFunc(...wired);
    if (needsDestructorStack) {
      runDestructors(destructors);
    } else {
      for (let i = isClassMethodFunc ? 1 : 2; i < argTypes.length; ++i) {
        const paramWired = wired[i - (isClassMethodFunc ? 0 : 1)];
        if (argTypes[i].destructorFunction !== null) argTypes[i].destructorFunction(paramWired);
      }
    }
    if (returns) return argTypes[0].fromWireType(rv);
  };
  Object.defineProperty(invokerFn, "length", { value: expectedArgCount });
  return createNamedFunction(humanName, invokerFn);
}

function __emval_get_method_caller(argCount, argTypes, kind) {
  const types = emval_lookupTypes(argCount, argTypes >>> 0);
  const retType = types.shift();
  const invokerFunction = (obj, func, destructorsRef, args) => {
    let offset = 0;
    const values = types.map((type) => {
      const value = type.readValueFromPointer(args + offset);
      offset += type.argPackAdvance;
      return value;
    });
    let rv;
    if (kind === 1) rv = Reflect.construct(func, values);
    else rv = kind === 0 ? func.call(obj, ...values) : func.call(...values);
    if (!retType.isVoid) return emval_returnValue(retType, destructorsRef, rv);
  };
  const functionName = `methodCaller<(${types.map((t) => t.name).join(", ")}) => ${retType.name}>`;
  return emval_addMethodCaller(createNamedFunction(functionName, invokerFunction));
}
