import EventEmitter from 'eventemitter3';
import type {
  PriceTick,
  PriceChange,
  ArbSignal,
  PolymarketBook,
  OrderPlaced,
  OrderSettled,
} from '../types';

interface Events {
  'price:tick':      (data: PriceTick)      => void;
  'price:change':    (data: PriceChange)    => void;
  'arb:signal':      (data: ArbSignal)      => void;
  'polymarket:book': (data: PolymarketBook) => void;
  'order:placed':    (data: OrderPlaced)    => void;
  'order:settled':   (data: OrderSettled)   => void;
}

const EventBus = new EventEmitter<Events>();

export default EventBus;
