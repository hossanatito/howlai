import { describeModuleContract } from "./module-contract";
import { testDelay, testEcho, testGain } from "./test-modules";

describeModuleContract(testGain, [{ gainDb: -60 }, { gainDb: 24 }]);
describeModuleContract(testDelay, [{ frames: 0 }, { frames: 4_800 }]);
describeModuleContract(testEcho, [{ feedback: 0 }, { feedback: 0.9 }]);
