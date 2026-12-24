/** Запасной набор иконок: Material Design Icons (Iconify, Apache-2.0). Лежат в сборке, сеть не нужна. */
import RocketLaunch from '@iconify-icons/mdi/rocket-launch';
import SpaceStation from '@iconify-icons/mdi/space-station';
import SatelliteVariant from '@iconify-icons/mdi/satellite-variant';
import Ufo from '@iconify-icons/mdi/ufo';
import Printer3d from '@iconify-icons/mdi/printer-3d';
import Printer3dNozzle from '@iconify-icons/mdi/printer-3d-nozzle';
import CubeScan from '@iconify-icons/mdi/cube-scan';
import LayersTriple from '@iconify-icons/mdi/layers-triple';
import Spray from '@iconify-icons/mdi/spray';
import ThermometerHigh from '@iconify-icons/mdi/thermometer-high';
import RulerSquare from '@iconify-icons/mdi/ruler-square';
import Chip from '@iconify-icons/mdi/chip';
import Resistor from '@iconify-icons/mdi/resistor';
import LedOn from '@iconify-icons/mdi/led-on';
import ExpansionCard from '@iconify-icons/mdi/expansion-card';
import SineWave from '@iconify-icons/mdi/sine-wave';
import SolderingIron from '@iconify-icons/mdi/soldering-iron';
import RaspberryPi from '@iconify-icons/mdi/raspberry-pi';
import UsbPort from '@iconify-icons/mdi/usb-port';
import Memory from '@iconify-icons/mdi/memory';
import BatteryHigh from '@iconify-icons/mdi/battery-high';
import RadioTower from '@iconify-icons/mdi/radio-tower';
import ElectricSwitch from '@iconify-icons/mdi/electric-switch';
import Cogs from '@iconify-icons/mdi/cogs';
import RobotIndustrial from '@iconify-icons/mdi/robot-industrial';
import PipeWrench from '@iconify-icons/mdi/pipe-wrench';
import HammerWrench from '@iconify-icons/mdi/hammer-wrench';
import ScrewMachineFlatTop from '@iconify-icons/mdi/screw-machine-flat-top';
import Nut from '@iconify-icons/mdi/nut';
import Engine from '@iconify-icons/mdi/engine';
import Fan from '@iconify-icons/mdi/fan';
import WaterPump from '@iconify-icons/mdi/water-pump';
import SawBlade from '@iconify-icons/mdi/saw-blade';
import Crane from '@iconify-icons/mdi/crane';
import PencilRuler from '@iconify-icons/mdi/pencil-ruler';
import PaletteSwatch from '@iconify-icons/mdi/palette-swatch';
import VectorCurve from '@iconify-icons/mdi/vector-curve';
import VectorSquare from '@iconify-icons/mdi/vector-square';
import FormatFont from '@iconify-icons/mdi/format-font';
import Eyedropper from '@iconify-icons/mdi/eyedropper';
import CodeBraces from '@iconify-icons/mdi/code-braces';
import SourceBranch from '@iconify-icons/mdi/source-branch';
import Console from '@iconify-icons/mdi/console';
import Api from '@iconify-icons/mdi/api';
import TestTube from '@iconify-icons/mdi/test-tube';
import ClipboardCheck from '@iconify-icons/mdi/clipboard-check';
import Bug from '@iconify-icons/mdi/bug';
import AbTesting from '@iconify-icons/mdi/ab-testing';
import Speedometer from '@iconify-icons/mdi/speedometer';
import CheckboxMarkedCircle from '@iconify-icons/mdi/checkbox-marked-circle';
import Microscope from '@iconify-icons/mdi/microscope';
import Alert from '@iconify-icons/mdi/alert';
import AlertOctagon from '@iconify-icons/mdi/alert-octagon';
import ShieldAlert from '@iconify-icons/mdi/shield-alert';
import FireAlert from '@iconify-icons/mdi/fire-alert';
import SkullCrossbones from '@iconify-icons/mdi/skull-crossbones';
import CashRemove from '@iconify-icons/mdi/cash-remove';
import ScaleBalance from '@iconify-icons/mdi/scale-balance';
import CalendarClock from '@iconify-icons/mdi/calendar-clock';
import CalendarAlert from '@iconify-icons/mdi/calendar-alert';
import TimerSand from '@iconify-icons/mdi/timer-sand';
import ClockFast from '@iconify-icons/mdi/clock-fast';
import ClockAlert from '@iconify-icons/mdi/clock-alert';
import FlagCheckered from '@iconify-icons/mdi/flag-checkered';

export const MDI_ICONS: Array<[id: string, label: string, category: string, body: string]> = [
  ['rocket-launch', 'Запуск ракеты', 'Космос', RocketLaunch.body],
  ['space-station', 'Космическая станция', 'Космос', SpaceStation.body],
  ['satellite-variant', 'Спутник', 'Космос', SatelliteVariant.body],
  ['ufo', 'НЛО', 'Космос', Ufo.body],
  ['printer-3d', '3D-принтер', '3D-печать', Printer3d.body],
  ['printer-3d-nozzle', 'Сопло экструдер печать', '3D-печать', Printer3dNozzle.body],
  ['cube-scan', 'Слайсер нарезка модели', '3D-печать', CubeScan.body],
  ['layers-triple', 'Слои печати', '3D-печать', LayersTriple.body],
  ['spray', 'Постобработка покраска', '3D-печать', Spray.body],
  ['thermometer-high', 'Температура стола сопла', '3D-печать', ThermometerHigh.body],
  ['ruler-square', 'Допуски размеры', '3D-печать', RulerSquare.body],
  ['chip', 'Микросхема чип', 'Электроника', Chip.body],
  ['resistor', 'Резистор', 'Электроника', Resistor.body],
  ['led-on', 'Светодиод', 'Электроника', LedOn.body],
  ['expansion-card', 'Плата расширения', 'Электроника', ExpansionCard.body],
  ['sine-wave', 'Сигнал осциллограф', 'Электроника', SineWave.body],
  ['soldering-iron', 'Паяльник пайка', 'Электроника', SolderingIron.body],
  ['raspberry-pi', 'Raspberry Pi одноплатник', 'Электроника', RaspberryPi.body],
  ['usb-port', 'USB разъём', 'Электроника', UsbPort.body],
  ['memory', 'Память', 'Электроника', Memory.body],
  ['battery-high', 'Батарея питание', 'Электроника', BatteryHigh.body],
  ['radio-tower', 'Антенна радио', 'Электроника', RadioTower.body],
  ['electric-switch', 'Выключатель реле', 'Электроника', ElectricSwitch.body],
  ['cogs', 'Механизм шестерни', 'Инженерия', Cogs.body],
  ['robot-industrial', 'Манипулятор робот', 'Инженерия', RobotIndustrial.body],
  ['pipe-wrench', 'Трубный ключ', 'Инженерия', PipeWrench.body],
  ['hammer-wrench', 'Ремонт сборка', 'Инженерия', HammerWrench.body],
  ['screw-machine-flat-top', 'Винт крепёж', 'Инженерия', ScrewMachineFlatTop.body],
  ['nut', 'Гайка', 'Инженерия', Nut.body],
  ['engine', 'Двигатель', 'Инженерия', Engine.body],
  ['fan', 'Вентилятор охлаждение', 'Инженерия', Fan.body],
  ['water-pump', 'Насос', 'Инженерия', WaterPump.body],
  ['saw-blade', 'Пила резка', 'Инженерия', SawBlade.body],
  ['crane', 'Кран монтаж', 'Инженерия', Crane.body],
  ['pencil-ruler', 'Эскиз чертёж', 'Дизайн', PencilRuler.body],
  ['palette-swatch', 'Образцы цвета', 'Дизайн', PaletteSwatch.body],
  ['vector-curve', 'Кривая вектор', 'Дизайн', VectorCurve.body],
  ['vector-square', 'Форма контур', 'Дизайн', VectorSquare.body],
  ['format-font', 'Шрифт типографика', 'Дизайн', FormatFont.body],
  ['eyedropper', 'Пипетка цвет', 'Дизайн', Eyedropper.body],
  ['code-braces', 'Код', 'Код', CodeBraces.body],
  ['source-branch', 'Ветка репозиторий', 'Код', SourceBranch.body],
  ['console', 'Консоль терминал', 'Код', Console.body],
  ['api', 'API интеграция', 'Код', Api.body],
  ['test-tube', 'Испытание', 'Тесты', TestTube.body],
  ['clipboard-check', 'Приёмка чеклист', 'Тесты', ClipboardCheck.body],
  ['bug', 'Баг ошибка', 'Тесты', Bug.body],
  ['ab-testing', 'A/B тест', 'Тесты', AbTesting.body],
  ['speedometer', 'Производительность', 'Тесты', Speedometer.body],
  ['checkbox-marked-circle', 'Тест пройден', 'Тесты', CheckboxMarkedCircle.body],
  ['microscope', 'Исследование', 'Тесты', Microscope.body],
  ['alert', 'Предупреждение', 'Риски', Alert.body],
  ['alert-octagon', 'Стоп критично', 'Риски', AlertOctagon.body],
  ['shield-alert', 'Угроза безопасность', 'Риски', ShieldAlert.body],
  ['fire-alert', 'Пожар перегрев', 'Риски', FireAlert.body],
  ['skull-crossbones', 'Опасно', 'Риски', SkullCrossbones.body],
  ['cash-remove', 'Перерасход бюджет', 'Риски', CashRemove.body],
  ['scale-balance', 'Юридический риск', 'Риски', ScaleBalance.body],
  ['calendar-clock', 'Срок дедлайн', 'Сроки', CalendarClock.body],
  ['calendar-alert', 'Просрочено', 'Сроки', CalendarAlert.body],
  ['timer-sand', 'Ожидание', 'Сроки', TimerSand.body],
  ['clock-fast', 'Срочно', 'Сроки', ClockFast.body],
  ['clock-alert', 'Срок горит', 'Сроки', ClockAlert.body],
  ['flag-checkered', 'Финиш релиз', 'Сроки', FlagCheckered.body],
];
